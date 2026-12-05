# 当前线上实例

| 资源 | 值 |
|---|---|
| 站点 | <https://submitvtb.r18g.fun> |
| 前端 | Pages 项目 `submit-vdb`（自定义域 `submitvtb.r18g.fun`，状态 active） |
| API | Worker `submit-vdb-api`，路由 `submitvtb.r18g.fun/api/*`（zone `r18g.fun`） |
| D1 | `submit-vdb` / `b623bad4-eacf-48f2-b00d-af930a932eca`（EEUR） |
| KV | `CACHE` / `e3c8c619dd6e453c910c8f1471fac96e` |
| Turnstile | widget `submit-vdb`，sitekey `0x4AAAAAAGhdpxE3WNcMPjF1`，已绑 `submitvtb.r18g.fun` |
| 管理员初始化令牌 | 见本地 `apps/api/.bootstrap-token`（已 gitignore） |

已验证：`/` 与静态资源 200；`/api/health`、`/api/meta`（10,382 条快照）正常；
Turnstile 服务端校验生效（伪造 token 返回 400 `turnstile_failed`）；
`/api/auth/me` 返回 `bootstrapAvailable: true`（还没有审核员）。

## 还差三个 secret

Worker 已部署，但缺 GitHub 凭据，所以**审核台无法登录、批准也不会真的写回仓库**。

```powershell
cd apps/api

# wrangler 没登录过时，先借 cf 的 OAuth token
$env:CLOUDFLARE_API_TOKEN = (Get-Content "$env:APPDATA\xdg.config\cloudflare\config\default.json" -Raw | ConvertFrom-Json).oauth_token

npx wrangler secret put GITHUB_TOKEN               # PAT：dd-center/vdb，Contents: Read and write
npx wrangler secret put GITHUB_OAUTH_CLIENT_ID     # OAuth App
npx wrangler secret put GITHUB_OAUTH_CLIENT_SECRET
```

secret 上传即生效，不需要重新 deploy。

### OAuth App

<https://github.com/settings/applications/new>

- Homepage URL：`https://submitvtb.r18g.fun`
- Authorization callback URL：`https://submitvtb.r18g.fun/api/auth/github/callback`

### PAT

<https://github.com/settings/personal-access-tokens/new>

- Repository access：Only select repositories → `dd-center/vdb`
- Permissions → Repository permissions → **Contents: Read and write**
- 其余留空（不需要 Issues / Pull requests / Actions）

## 首次管理员

配好上面的 secret 后打开 <https://submitvtb.r18g.fun/login>，
用 `.bootstrap-token` 里的令牌 + 自己的 GitHub 用户名创建第一个管理员。
之后在 `/admin` 里加其他审核员。

## 重新部署

```powershell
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
