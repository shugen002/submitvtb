# API 参考

Base URL：同域 `/api`（可用 `VITE_API_BASE` 改）。除特别说明外均为 JSON。

错误统一为：

```json
{ "error": { "code": "validation_failed", "message": "…", "details": { } } }
```

## 公共

### `GET /api/health`

```json
{ "ok": true, "now": 1796496662564 }
```

### `GET /api/meta`

平台配置与站点信息，前端启动时拉一次。

```json
{
  "siteName": "submit.vtbs.moe",
  "turnstileSiteKey": "0x4AAA…",
  "platforms": ["youtube", "bilibili", "…"],
  "linkSyntax": { "bilibili": "https://space.bilibili.com/{id}" },
  "repo": "dd-center/vdb",
  "branch": "master",
  "stats": { "entries": 10383, "snapshotAt": 1796496600000 }
}
```

### `GET /api/vtbs?q=&page=1&pageSize=30`

在 KV 快照上做搜索（文件名、名字、平台账号都参与匹配，空格分隔多个关键词）。

```json
{
  "total": 2,
  "page": 1,
  "pageSize": 30,
  "items": [
    {
      "file": "测试条目",
      "name": "测试条目",
      "names": { "cn": "测试条目" },
      "type": "vtuber",
      "bot": false,
      "group": null,
      "accounts": 1
    }
  ],
  "snapshotAt": 1796496600000
}
```

### `GET /api/vtbs/:file`

从 git 读单个文件（用于编辑，带 `sha` 做乐观锁）。

```json
{ "file": "测试条目", "sha": "9c1f…", "content": { "name": { "cn": "测试条目" } } }
```

### `GET /api/groups`

```json
{ "items": ["英灵殿ValhallaClub", "…"] }
```

### `POST /api/submissions`

匿名提交。需要 Turnstile token（未配置 secret 时跳过）。

```json
{
  "note": "补充了 bilibili 直播间账号",
  "contact": "optional",
  "turnstileToken": "0.xxx",
  "change": {
    "file": "测试条目",
    "action": "put",
    "baseBlobSha": "9c1f…",
    "content": { "name": { "cn": "测试条目" }, "accounts": { "bilibili": "123" } }
  }
}
```

- **一次只能提交一个文件**：`change` 是对象，不是数组；传 `changes` 数组会被 `400 no_change` 拒绝。
- `action` 取 `put`（新增或修改）或 `delete`（移除）；单文件 ≤ 64 KB。
- `baseBlobSha` 可选；带上才能在审核阶段检测「提交后被人改过」。
- 校验不通过返回 `422 validation_failed`，`details.issues` 是完整问题列表。
- 账号已存在于其他「待审核/观察中/已驳回」提交时返回 `422 account_conflict`，`details.conflicts` 带编号、状态与理由；请求带 `extraNote`（≥5 字）才会放行。

成功 `201`：

```json
{
  "id": "1912430c4d1dca9ff3f7",
  "code": "SSVZ-LGFK",
  "createdAt": 1796496675433,
  "warnings": []
}
```

编号是公开的（`C-YYMMDD-XXXX`），凭它可以在 `/status` 查进度。

### `GET /api/submissions/status?code=SSVZ-LGFK`

```json
{
  "status": "approved",
  "note": "…",
  "createdAt": 1796496675433,
  "decidedAt": 1796496735029,
  "decisionNote": "looks good",
  "commitSha": "…",
  "changes": [{ "file": "测试条目", "action": "put", "result": "applied" }]
}
```

## 认证

### `GET /api/auth/github?redirect=/review`

302 到 GitHub 授权页（scope `read:user read:org`）。回调地址为 `/api/auth/github/callback`。

### `GET /api/auth/github/callback?code=&state=`

校验 `state` → 换 access token → 取用户 → 用**该 token** 跑一次 GraphQL：

```graphql
{ organization(login: "dd-center") { viewerIsAMember }
  repository(owner: "dd-center", name: "vdb") { viewerPermission } }
```

组织成员或仓库协作者 → 建立会话（HttpOnly Cookie，7 天）；否则跳回
`/login?error=not_allowed&reason=…`。GraphQL 不可用时回退到
`GET /user/memberships/orgs/{org}` + `GET /repos/{owner}/{repo}`。

### `GET /api/auth/me`

```json
{
  "reviewer": { "github_id": 1, "login": "you", "role": "admin" },
  "policy": { "org": "dd-center", "repo": "dd-center/vdb" }
}
```

### `POST /api/auth/logout`

### `GET /api/auth/dev-login?login=<name>&role=admin&redirect=/review`

仅 `DEV_LOGIN=1` 时存在，直接发一个本地会话，用于本地开发，生产必须关闭。

## 审核（需登录）

### `GET /api/review/submissions?status=pending&page=1&pageSize=20`

`status` 取 `pending | approved | rejected | all`。

### `GET /api/review/submissions/:id`

```json
{
  "submission": { "id": "…", "codeHint": "SSVZ", "status": "pending", "changeCount": 1 },
  "changes": [
    {
      "file": "测试条目",
      "action": "put",
      "content": { "name": { "cn": "测试条目" } },
      "result": "pending",
      "baseBlobSha": "9c1f…",
      "currentSha": "9c1f…",
      "conflict": false,
      "diff": [{ "path": "name.cn", "kind": "changed", "before": "旧", "after": "新" }]
    }
  ],
  "issues": [],
  "canApprove": true
}
```

`conflict: true` 表示提交之后该文件的 blob sha 变了，批准时需要显式选择处理方式。

### `POST /api/review/submissions/:id/approve`

```json
{
  "note": "可选备注",
  "resolution": { "测试条目": "overwrite" }
}
```

`resolution` 只对冲突文件生效：`overwrite` 用本次内容覆盖，`skip` 保留仓库当前版本。
有未解决的冲突时返回 `409 conflict`，`details.conflicts` 列出文件与当前 sha；
合并后数据校验不通过返回 `409 validation_failed`。

成功：

```json
{ "ok": true, "commitSha": "…", "applied": ["测试条目.json"], "skipped": [] }
```

### `POST /api/review/submissions/:id/reject`

```json
{ "note": "信息不足，请补充账号" }
```

理由至少 3 个字符。

## 管理（需 admin）

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/api/admin/policy` | 当前的授权规则（组织、仓库、角色映射） |
| `GET` | `/api/admin/audit?limit=50` | 审计日志 |

没有审核员 CRUD：权限由 GitHub 在登录时判定。
