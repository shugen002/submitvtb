# 当前线上实例

| 资源 | 值 |
|---|---|
| 站点 | <https://submitvtb.r18g.fun> |
| 前端 | Pages 项目 `submit-vdb`（自定义域 `submitvtb.r18g.fun`，状态 active） |
| API | Worker `submit-vdb-api`，路由 `submitvtb.r18g.fun/api/*`（zone `r18g.fun`） |
| D1 | `submit-vdb` / `b623bad4-eacf-48f2-b00d-af930a932eca`（EEUR） |
| KV | `CACHE` / `e3c8c619dd6e453c910c8f1471fac96e` |
| Turnstile | widget `submit-vdb`，sitekey `0x4AAAAAAGhdpxE3WNcMPjF1`，已绑 `submitvtb.r18g.fun` |
| 写入仓库 | `RootStation/vdb`（dd-center/vdb 的 fork） |
| 数据快照 | 仍读 `https://vdb.vtbs.moe/json`（fork 还没发布自己的 JSON） |
| 授权来源 | `dd-center` 组织成员 或 `RootStation/vdb` 仓库协作者 |

已验证：`/` 与静态资源 200；`/api/health`、`/api/meta` 正常；
Turnstile 服务端校验生效（伪造 token 返回 400 `turnstile_failed`）。

## 还差的 secret

Worker 已部署，但缺 GitHub 凭据，所以**登录和批准还不可用**。

```powershell
cd apps/api

# wrangler 没登录过时，先借 cf 的 OAuth token
$env:CLOUDFLARE_API_TOKEN = (Get-Content "$env:APPDATA\xdg.config\cloudflare\config\default.json" -Raw | ConvertFrom-Json).oauth_token

# 推荐：复制 token 到剪贴板后跑这个，它会先验证再上传
pwsh ../scripts/set-github-token.ps1

npx wrangler secret put GITHUB_OAUTH_CLIENT_ID     # OAuth App
npx wrangler secret put GITHUB_OAUTH_CLIENT_SECRET
```

secret 上传即生效，不需要重新 deploy。

`GET /api/health` 会告诉你 token 的状态：

```json
{ "github": { "configured": true, "ok": true, "login": "your-bot", "tokenShape": "fine-grained" } }
```

- `tokenShape: "unknown"` → 存进去的不是 token 本身（多半是粘贴时混进了别的内容）
- `ok: false` + `status: 401` → GitHub 不认这个 token（过期、被撤销、或复制不全）
- `ok: true` 但批准时报 403/404 → 缺 `Contents: Read and write`，或组织未批准该 fine-grained token

### OAuth App

<https://github.com/settings/applications/new>

- Homepage URL：`https://submitvtb.r18g.fun`
- Authorization callback URL：`https://submitvtb.r18g.fun/api/auth/github/callback`

登录时请求的 scope 是 `read:user read:org`（用来判断组织成员身份）。

### PAT

<https://github.com/settings/personal-access-tokens/new>

- Repository access：Only select repositories → `RootStation/vdb`
- Permissions → Repository permissions → **Contents: Read and write**
- 其余留空（不需要 Issues / Pull requests / Actions / Organization）

### 关于 fork 的发布

`RootStation/vdb` 只有 `master`，Actions 在 fork 上默认不跑，所以它不会生成
`json/*.json`。本站因此仍读 upstream 的快照，再把 D1 里已批准的改动回放上去。

如果以后想让 fork 自己发布，注意先改 `.github/workflows/nodejs.yml` 里的
`cname: vdb.vtbs.moe`，否则会去抢 upstream 的自定义域。

## 登录

配好 secret 后直接打开 <https://submitvtb.r18g.fun/login> 用 GitHub 登录：

- dd-center 成员 / vdb 协作者 → 审核员
- vdb 仓库 admin / maintain → 管理员

没有初始化步骤，也没有名单要维护。

## 重新部署

```powershell
# 数据库迁移（有新 migration 时）
cd apps/api; npx wrangler d1 migrations apply submit-vdb --remote

# API
cd apps/api; npx wrangler deploy

# 前端
pnpm --filter @submit-vdb/web build
cd apps/web; npx wrangler pages deploy dist --project-name submit-vdb --branch main
```

## 日志与排查

```powershell
cd apps/api
npx wrangler tail submit-vdb-api
```
