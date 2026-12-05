# 设计说明

## 要解决的问题

原版把「编辑 → 审核 → 合并 → 发布」全部压在 GitHub 上：
提交要开 Issue，审核要在 Issue 里看 base64 指令，合并要 bot 开 PR，
CI 挂了要靠人肉读 Actions 日志。对熟悉 git 的人还行，对普通提交者门槛很高。

目标：保留 git 作为数据源和发布通道，把**审核工作流**搬到一个专门的前后端里。

## 关键决策

### 1. 数据仍然以 git 仓库为准

没有把数据搬进 D1。原因：

- `vdb.vtbs.moe` 的发布链路（Actions + gh-pages）不用改，下游消费者无感；
- 数据可以被 fork、diff、revert，不锁死在某个数据库里；
- 出问题时用 git 就能回滚，不需要写迁移脚本。

D1 只存「审核状态」：谁提交了什么、谁批准的、审计日志。即使 D1 丢了，
仓库里的数据仍然完整，丢的只是历史审核记录。

### 2. 一次提交 = 一个变更集

`submissions` 1 : N `changes`，每个 change 是「整文件写入」或「删除」。
没有做字段级 patch，因为 vdb 的文件本来就是完整文档，整文件替换语义更简单，
diff 在展示层用 `diffDocument` 算。

这样批量导入（一次改几十个文件）和单条编辑走同一条路径。

### 3. 校验放在服务端，且是「全量」的

vdb 的规则里最麻烦的是**跨文件**的账号去重：同一个 bilibili id 不能在两个文件里出现。
所以不能只校验本次改动的文件，必须 `快照 + 改动` 全量跑一遍。

实现上直接移植了 vdb 的 9 条规则（`packages/vdb/src/validate.ts`），
消息保持中英双语，尽量和原来的 CI 输出一致，降低审核员的认知成本。

提交时校验一次（挡住明显错误），批准时再校验一次（挡住并发导致的冲突）。

### 4. 乐观锁用 blob sha，不用文件内容比较

提交者在编辑时拿到文件的 blob sha。审核时如果仓库里该文件的 sha 变了，
说明期间有人改过，`conflict: true`，审核员必须显式选择：

- `overwrite`：以本次提交为准（等价于原版 PR 的 force push）；
- `skip`：保留仓库版本，本次改动不写入。

不选就不让批准，避免静默覆盖。

### 5. 原子提交用 Git Data API

一次批准对应一个 commit：

```
createBlob(每个文件) → createTree(base_tree=head.tree) → createCommit(parents=[head]) → PATCH refs/heads/master
```

`PATCH ref` 带 `force: false`，如果 master 在期间动了会返回 422/409，
客户端回到第一步基于新 head 重建（最多 5 次）。这样不会出现半提交。

### 6. 快照缓存 + 就地修补

Worker 不逐文件读 GitHub 来拼数据集，而是缓存 `vdb.vtbs.moe/json/fs.json`（约 1 MB，KV 2 分钟 TTL）。
搜索、diff 基准、全量校验都基于这份快照。

批准成功后立刻把变更套进 KV 快照，这样下一个提交马上就能看到刚合入的数据，
不用等 Actions 重新发布（通常要几十秒）。快照过期后会从 gh-pages 重新拉取。

### 7. 匿名提交 + 公开编号

提交不需要账号（和原版一致），用三层防护：

- Turnstile 人机验证；
- 每 IP 每小时限流（KV 计数，默认 30）；
- 一次最多 25 个文件、单文件 64 KB。

每次提交拿到一个编号 `C-YYMMDD-XXXX`，它就是工单号：不加密、不隐藏，提交者、
审核员、管理员看到的是同一个字符串，凭它在 `/status` 查进度。
早期版本用过需要自己保管的「查询码」，但社区里丢了码的人比防住的人多，收益为负。

### 8. 审核权限来自 GitHub，本站不维护名单

早期版本用一张 `reviewers` 表 + 一次性 bootstrap token 建第一个管理员。这等于把
GitHub 已经维护好的东西再抄一遍，还得处理「谁加人、谁删人、第一个管理员怎么来」。

现在登录时用**登录者本人的 OAuth token** 跑一次 GraphQL：

```graphql
{ organization(login: "dd-center") { viewerIsAMember }
  repository(owner: "dd-center", name: "vdb") { viewerPermission } }
```

- `viewerIsAMember` → dd-center 成员
- `viewerPermission` → vdb 仓库里的角色（ADMIN / MAINTAIN / WRITE / TRIAGE / READ）

任一满足即可审核；仓库 admin/maintain 视为管理员。用本人的 token 而不是 bot token，
好处是 bot PAT 不需要 `read:org` 或 Administration 权限，最小权限原则。

代价是角色在登录时固化到会话里（7 天），被移出组织后最长 7 天仍可审核。
需要立刻生效就删 `sessions` 行——这是有意的取舍，换取每个请求零 GitHub 调用。

### 9. 没有 token 时的 mock 模式

`wrangler dev` 默认没有 secret。如果每次读文件都打 GitHub 会全部 401，
审核链路完全没法调试。所以 `MOCK_GITHUB=1` 时（只在 `.dev.vars` 里设）：

- `file()` 从 KV 快照里读，sha 用 FNV-1a 算一个稳定假值；
- `commitFiles()` 直接把改动写回 KV 快照，返回 `mock…` 的 commit id。

它是显式开关而不是「没 token 就自动开」，这样线上漏配 token 时会直接报 502，
而不是假装批准成功。

### 10. 写入目标是 fork，站点用 D1 回放保持同步

`dd-center/vdb` 是真实在用的仓库，直接往里提交风险太高。所以 Worker 写的是
`RootStation/vdb`（fork），验证没问题之后再合并回 upstream。

但 fork 没有自己的 `gh-pages`（Actions 默认不在 fork 上跑），也就没有自己的
`fs.json`。站点如果只读 upstream 快照，会出现「刚批准的内容 2 分钟后消失」——
KV 快照过期后重新拉的是 upstream。

解决办法：把 D1 里所有 `result = 'applied'` 的变更当成持久 overlay，
每次刷新快照后按 `id` 顺序回放上去（同一文件后者覆盖前者）。

- 站点看到的 = upstream 已发布数据 + 本站已批准的改动；
- 不需要为 1 万个文件逐个调 GitHub API；
- 等 fork 开始发布自己的 JSON、或改动合回 upstream，回放内容与快照一致，退化成空操作。

代价：如果 upstream 独立修改了某个我们已批准的文件，overlay 会盖住 upstream 的新版本，
直到有人重新审核那个文件。对 staging 环境来说这是预期行为。

## 失败模式

| 场景 | 行为 |
|---|---|
| 提交时 GitHub 挂了 | 返回 502 `github_error`，不落库 |
| 批准时 ref 冲突 | 内部重试 5 次，仍失败返回 502 |
| 批准时文件被人改过 | 409 `conflict`，要求审核员选择处理方式 |
| 批准时合并数据校验不通过 | 409 `validation_failed`，commit 不会发生 |
| D1 挂了 | 提交/审核不可用，但仓库数据与线上 JSON 不受影响 |
| 快照落后于 master | 冲突检测用实时 Contents API 兜底，不会误判为无冲突 |

## 为什么不用 R2 / Durable Objects

- 数据集 1 MB，KV 单值上限 25 MB，够用且读延迟低。
- 限流计数器精度要求不高，KV 的最终一致可以接受；要更严格可以换 Durable Object，
  代价是多一个绑定和一次 RPC，目前不值得。
- 并发批准的概率极低，GitHub 的 ref compare-and-swap 已经提供了正确性保证。
