# 部署到 Cloudflare

前提：一个 Cloudflare 账号、`pnpm`、`npx wrangler login` 已登录。

## 1. 创建资源

```bash
cd apps/api

# D1（提交记录、审核员、会话、审计）
npx wrangler d1 create submit-vdb

# KV（数据集快照、限流计数）
npx wrangler kv namespace create CACHE
```

把返回的 `database_id` 和 KV `id` 填进 `apps/api/wrangler.toml`。
同时把 `PUBLIC_ORIGIN` 改成最终的前端地址，`TURNSTILE_SITE_KEY` 改成正式 site key。

```bash
# 建表
pnpm --filter @submit-vdb/api db:migrate:remote
```

## 2. 配置 secret

```bash
cd apps/api
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put GITHUB_OAUTH_CLIENT_ID
npx wrangler secret put GITHUB_OAUTH_CLIENT_SECRET
npx wrangler secret put TURNSTILE_SECRET
npx wrangler secret put ADMIN_BOOTSTRAP_TOKEN
```

- `GITHUB_TOKEN`：Fine-grained PAT，仅授权 `dd-center/vdb`，权限 `Contents: Read and write`。
  不需要 Actions / PR / Issues 权限。
- `TURNSTILE_SECRET`：Cloudflare Dashboard → Turnstile → 站点 → Secret Key。
- `ADMIN_BOOTSTRAP_TOKEN`：随便生成一串，用完即失效（只在审核员表为空时有效）。

## 3. GitHub OAuth App

Settings → Developer settings → OAuth Apps → New OAuth App：

- Homepage URL：`https://<你的域名>`
- Authorization callback URL：`https://<你的域名>/api/auth/github/callback`

把 Client ID / Client Secret 填进上一步的 secret。
注意 callback 必须和 Worker 实际暴露 `/api` 的域名一致。

## 4. 部署 API

```bash
pnpm --filter @submit-vdb/api deploy
```

## 5. 部署前端（Pages）

```bash
pnpm --filter @submit-vdb/web deploy
# 等价于 pnpm build && wrangler pages deploy dist --project-name submit-vdb
```

首次会创建 Pages 项目。之后在 Pages 项目里绑定自定义域名。

## 6. 建议：同域部署（很重要）

Cookie 会话在跨站时会被浏览器拦截。推荐让前端和 API 共用一个域名：

- Pages 自定义域名：`submit.example.com`
- Workers Routes：`submit.example.com/api/*` → `submit-vdb-api`

这样 `/api` 与页面同源，Cookie 是 `SameSite=Lax`，不需要 `SameSite=None`。
`apps/api/wrangler.toml` 里加：

```toml
routes = [
  { pattern = "submit.example.com/api/*", zone_name = "example.com" }
]
```

如果确实要跨域（例如 API 在 `api.example.com`），本项目会自动把 Cookie 切成
`SameSite=None; Secure`，但这依赖浏览器允许第三方 Cookie，不推荐。

## 7. 创建第一名管理员

打开 `https://<域名>/login`，页面会显示「初始化第一名管理员」，
填入 `ADMIN_BOOTSTRAP_TOKEN` 和一个 GitHub 用户名即可。
创建成功后该入口自动消失（审核员表非空）。

之后在 `/admin` 里添加其他审核员。

## 8. 验证

1. 匿名提交一条新条目（Turnstile 通过），拿到查询码。
2. `/status` 用查询码能看到 `pending`。
3. 审核员登录 `/review`，看到 diff 和校验结果。
4. 批准后回 `dd-center/vdb` 看是否出现一条 `chore(vdb): apply submission …` 的 commit，
   以及 Actions 是否重新生成了 `json/*.json`。

## 回滚

- 数据回滚：在 vdb 仓库 `git revert` 对应 commit 即可，Actions 会重新发布。
- 审核记录回滚：D1 里把 `submissions.status` 改回 `pending` 不会撤销已提交的 commit，
  需要同时 revert 仓库。
