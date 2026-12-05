# submit.vtbs.moe 替代品

VTuber 数据库（[dd-center/vdb](https://github.com/dd-center/vdb)）的提交与审核前端，
用 Cloudflare Workers + Pages 重写，**审核不再经过 GitHub Issue / PR**。

线上实例：<https://submitvtb.r18g.fun>

数据仍然以 git 仓库为唯一数据源：审核通过后由 Worker 以服务端身份提交到
`RootStation/vdb`（`dd-center/vdb` 的 fork，先在这里验证，不直接动 upstream），
仓库现有的 Actions 会照常跑 `npm test` + `generator.mjs` 并发布 `vdb.vtbs.moe/json/*.json`。
GitHub 只剩下三件事：存数据、部署、给审核员做身份认证。

## 和原版的区别

| | 原版 submit.vtbs.moe | 本项目 |
|---|---|---|
| 提交 | 浏览器里编辑，生成 base64 指令塞进 Issue | `POST /api/submissions`，存进 D1 |
| 审核 | 有人在 Issue 里看 diff、开 PR、等 CI | 自建审核台：字段级 diff + 服务端全量校验 |
| 合并 | bot 把多个 Issue 合成一个 commit | 每次批准即时生成一次原子 commit（乐观锁重试） |
| 通知 | Issue 评论 | 提交后拿到编号 `C-YYMMDD-XXXX`，`/status` 自助查询 |
| 数据 | `vtbs/*.json` | 不变 |
| 发布 | vdb 仓库 Actions | 不变（push 即触发） |

## 架构

```
浏览器 (Vue 3, Pages)
   │  /api/*
   ▼
Cloudflare Worker (Hono)
   ├─ D1     提交记录 / 审核员 / 会话 / 审计日志
   ├─ KV     数据集快照（fs.json）、限流计数、配置覆盖
   ├─ Turnstile  匿名提交的人机验证
   ├─ GitHub OAuth  审核员登录
   └─ GitHub API    读文件 / 写 blob / 建 tree / 建 commit / 移动 ref
                                  │
                                  ▼
                        dd-center/vdb @ master
                                  │ push 触发
                                  ▼
                   Actions: npm test → generator.mjs → gh-pages
```

审核一次提交的流程：

1. 提交者填好一条资料（名字、类型、账号），带 Turnstile token 直接提交。
2. Worker 拉取 `fs.json` 快照，把改动套上去跑**全量校验**（社团存在、账号全局不重复、
   平台已知、`bilibili/niconico/weibo/163music` 的 id 必须是数字、文件名规则、`name.default` 必填）。
   有 error 直接 422，不落库。
3. 校验通过 → 写 `submissions` + `changes`，返回编号 `C-YYMMDD-XXXX`（公开，可凭它查进度）。
4. 审核台展示每个文件的字段级 diff、实时校验结果、以及「提交之后文件是否被别人改过」。
5. 批准时再校验一次（以最新快照为准），然后通过 Git Data API 生成一个 commit：
   blob → tree → commit → 更新 ref。ref 更新是 compare-and-swap，冲突就基于新 head 重试。
6. 逐文件结果写回 D1（applied / skipped），写审计日志，并就地修补 KV 快照，
   让后续提交立刻能看到刚合入的数据（不必等 CI 重新发布）。

审核员权限不在本站维护：登录时用本人的 OAuth token 问一次 GitHub
（`organization.viewerIsAMember` + `repository.viewerPermission`），
`dd-center` 成员或写入仓库的协作者即可审核，仓库 admin/maintain 视为管理员。

因为写入目标是 fork、它还没有自己的 `gh-pages`，站点读的仍是 upstream 的
`vdb.vtbs.moe/json/fs.json`。为了让批准过的改动不会在快照过期后「消失」，
加载快照后会把 D1 里所有 `applied` 的变更按顺序回放上去（同一文件后者覆盖前者）。
等 fork 自己发布 JSON、或者改动合回 upstream，这层回放就变成幂等的空操作。

## 目录

```
apps/
  api/          Cloudflare Worker（Hono + D1 + KV）
    src/
      routes/   public / auth / review / admin
      github.ts GitHub API 客户端 + 原子提交 + 无 token 时的本地 mock
      dataset.ts 数据集快照（KV 缓存 fs.json）
    migrations/ D1 表结构
  web/          Vue 3 + Vite + Naive UI + TypeScript（Cloudflare Pages）
    src/views/  Home / Edit / Drafts / Status / Login / Review / ReviewDetail / Admin
packages/
  vdb/          与原 vdb 兼容的 schema、parse、校验规则、字段级 diff（前后端共用）
```

## 本地开发

```bash
pnpm install
cp apps/api/.dev.vars.example apps/api/.dev.vars   # 填 token / OAuth，或留空用 mock

# 1. 建表（本地 SQLite）
pnpm --filter @submit-vdb/api db:migrate

# 2. 起 API（8787）和前端（5173，/api 已代理到 8787）
pnpm dev
```

打开 <http://localhost:5173>。

**没有 GitHub token 时会自动进入 mock 模式**：读文件走 `vdb.vtbs.moe` 快照，
批准只修改本地 KV 快照，不会真的 push。这样 `wrangler dev` 零配置可用。

要登录审核台，把 `.dev.vars` 里的 `DEV_LOGIN` 设为 `1`，访问
`http://localhost:5173/api/auth/dev-login?login=you&role=admin&redirect=/review`。
它直接发一个本地会话，不经过 GitHub。`DEV_LOGIN` 默认关闭，生产环境绝不要打开。

## 测试

```bash
pnpm test        # 共享包的校验/diff 单测 + Worker 的提交重试/编码单测
pnpm typecheck   # 三个包全量类型检查
pnpm build       # 前端生产构建
```

## 部署

见 [docs/DEPLOY.md](docs/DEPLOY.md)。API 参考见 [docs/API.md](docs/API.md)，
设计取舍见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 环境变量

| 名称 | 位置 | 说明 |
|---|---|---|
| `GITHUB_OWNER` / `GITHUB_REPO` / `GITHUB_BRANCH` | `wrangler.toml` | 写入目标，默认 `RootStation/vdb@master` |
| `VDB_JSON_URL` | `wrangler.toml` | 数据集快照来源，默认 `https://vdb.vtbs.moe/json` |
| `PUBLIC_ORIGIN` | `wrangler.toml` | 前端地址，用于 CORS 和 OAuth 回跳 |
| `TURNSTILE_SITE_KEY` | `wrangler.toml` | 公开的 Turnstile site key |
| `RATE_LIMIT_PER_HOUR` | `wrangler.toml` | 每个 IP 每小时提交上限 |
| `DEV_LOGIN` | `wrangler.toml` | 本地开发登录开关，生产必须为 `0` |
| `MOCK_GITHUB` | `wrangler.toml` | 本地 mock 开关，生产必须为 `0` |
| `AUTH_ORG` | `wrangler.toml` | 哪些人的 GitHub 账号可以审核，默认 `dd-center` |
| `GITHUB_TOKEN` | secret | 对 vdb 仓库有 Contents 读写权限的 PAT |
| `GITHUB_OAUTH_CLIENT_ID` / `_SECRET` | secret | 审核员登录用的 OAuth App |
| `TURNSTILE_SECRET` | secret | Turnstile 服务端密钥 |

## 已知取舍

- 快照来自 gh-pages，可能比 git master 落后几十秒。因此批准时会用 Contents API
  重新读取每个被改文件，用 blob sha 做冲突检测，不会静默覆盖别人的改动。
- 校验是「快照 + 本次改动」的全量校验。两个人同时提交不冲突的改动时，
  后批准的那次会在批准阶段被发现账号重复并拦下（而不是在提交阶段）。
- 会话存在 D1，不依赖第三方；审核员只有名单内的 GitHub 账号能进。
- 删除文件、批量导入都走同一个变更集模型，一次提交最多 25 个文件。
