import { Hono } from 'hono'
import type { AppEnv } from '../env'
import {
  clearSessionCookie,
  cookieOptions,
  createSession,
  currentReviewer,
  destroySession,
  OAUTH_STATE_COOKIE,
  reviewerCount,
  sessionCookie,
} from '../auth'
import { exchangeOAuthCode, fetchGitHubUser, fetchOAuthUser } from '../github'
import { ApiError, parseCookie, randomId, readJson, serializeCookie } from '../util'

const routes = new Hono<AppEnv>()

function safeRedirect(env: AppEnv['Bindings'], target: string | null | undefined): string {
  const fallback = `${env.PUBLIC_ORIGIN.replace(/\/$/, '')}/review`
  if (!target) return fallback
  try {
    const url = new URL(target, env.PUBLIC_ORIGIN)
    if (new URL(env.PUBLIC_ORIGIN).origin === url.origin) return url.toString()
  } catch {
    // ignore
  }
  return fallback
}

routes.get('/github', (c) => {
  if (!c.env.GITHUB_OAUTH_CLIENT_ID || !c.env.GITHUB_OAUTH_CLIENT_SECRET) {
    throw new ApiError(500, 'oauth_not_configured', '未配置 GitHub OAuth / GitHub OAuth is not configured')
  }

  const state = randomId(16)
  const target = safeRedirect(c.env, c.req.query('redirect'))
  const redirectUri = `${new URL(c.req.url).origin}/api/auth/github/callback`

  c.header(
    'Set-Cookie',
    serializeCookie(OAUTH_STATE_COOKIE, `${state}|${target}`, { ...cookieOptions(c.env, c.req.raw), maxAge: 600 }),
  )

  const authorize = new URL('https://github.com/login/oauth/authorize')
  authorize.searchParams.set('client_id', c.env.GITHUB_OAUTH_CLIENT_ID)
  authorize.searchParams.set('redirect_uri', redirectUri)
  authorize.searchParams.set('scope', 'read:user')
  authorize.searchParams.set('state', state)
  authorize.searchParams.set('allow_signup', 'false')

  return c.redirect(authorize.toString())
})

routes.get('/github/callback', async (c) => {
  const code = c.req.query('code')
  const state = c.req.query('state')
  const cookie = parseCookie(c.req.raw.headers.get('cookie'), OAUTH_STATE_COOKIE)
  const [expectedState, target] = (cookie ?? '').split('|')

  if (!code || !state || !expectedState || state !== expectedState) {
    throw new ApiError(400, 'oauth_state_mismatch', '登录校验失败，请重试 / OAuth state mismatch')
  }

  const redirectUri = `${new URL(c.req.url).origin}/api/auth/github/callback`
  const token = await exchangeOAuthCode(c.env, code, redirectUri)
  const user = await fetchOAuthUser(token)

  const reviewer = await c.env.DB.prepare('SELECT github_id, login, role FROM reviewers WHERE github_id = ?')
    .bind(user.id)
    .first<{ github_id: number; login: string; role: 'reviewer' | 'admin' }>()

  if (!reviewer) {
    return c.redirect(`${c.env.PUBLIC_ORIGIN.replace(/\/$/, '')}/login?error=not_allowed`)
  }

  const sid = await createSession(c.env, reviewer)
  c.header('Set-Cookie', sessionCookie(c.env, c.req.raw, sid))

  return c.redirect(safeRedirect(c.env, target))
})

routes.get('/me', async (c) => {
  const reviewer = c.get('reviewer') ?? (await currentReviewer(c.env, c.req.raw))
  const count = await reviewerCount(c.env)
  return c.json({
    reviewer,
    bootstrapAvailable: count === 0 && !!c.env.ADMIN_BOOTSTRAP_TOKEN,
  })
})

routes.post('/logout', async (c) => {
  await destroySession(c.env, c.req.raw)
  c.header('Set-Cookie', clearSessionCookie(c.env, c.req.raw))
  return c.json({ ok: true })
})

/**
 * Create the very first admin. Only works while the reviewers table is empty,
 * so a leaked bootstrap token cannot add accounts later.
 */
routes.post('/bootstrap', async (c) => {
  const body = await readJson<{ token?: string; login?: string }>(c.req.raw)

  if (!c.env.ADMIN_BOOTSTRAP_TOKEN) {
    throw new ApiError(404, 'bootstrap_disabled', '未启用初始化 / bootstrap is disabled')
  }
  if (await reviewerCount(c.env)) {
    throw new ApiError(409, 'already_bootstrapped', '管理员已存在 / an admin already exists')
  }
  if (body.token !== c.env.ADMIN_BOOTSTRAP_TOKEN) {
    throw new ApiError(403, 'invalid_token', '初始化令牌错误 / invalid bootstrap token')
  }
  if (!body.login || !/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(body.login)) {
    throw new ApiError(400, 'invalid_login', 'GitHub 用户名格式错误 / invalid GitHub login')
  }

  const user = await fetchGitHubUser(body.login)
  await c.env.DB.prepare(
    "INSERT INTO reviewers (github_id, login, role, created_at, created_by) VALUES (?, ?, 'admin', ?, 'bootstrap')",
  )
    .bind(user.id, user.login, Date.now())
    .run()

  const reviewer = { github_id: user.id, login: user.login, role: 'admin' as const }
  const sid = await createSession(c.env, reviewer)
  c.header('Set-Cookie', sessionCookie(c.env, c.req.raw, sid))

  return c.json({ reviewer }, 201)
})

/**
 * Local development shortcut: `GET /api/auth/dev-login?login=tester`.
 * Only active when DEV_LOGIN=1 (never set in production), and only for
 * accounts that already exist in the reviewers table.
 */
routes.get('/dev-login', async (c) => {
  if (c.env.DEV_LOGIN !== '1') throw new ApiError(404, 'not_found', 'dev login disabled')

  const login = c.req.query('login')
  if (!login) throw new ApiError(400, 'invalid_login', '缺少 login 参数 / missing login')

  const reviewer = await c.env.DB.prepare('SELECT github_id, login, role FROM reviewers WHERE lower(login) = lower(?)')
    .bind(login)
    .first<{ github_id: number; login: string; role: 'reviewer' | 'admin' }>()

  if (!reviewer) throw new ApiError(403, 'not_allowed', '该账号不在审核员名单 / not a reviewer')

  const sid = await createSession(c.env, reviewer)
  c.header('Set-Cookie', sessionCookie(c.env, c.req.raw, sid))
  return c.redirect(safeRedirect(c.env, c.req.query('redirect') ?? '/review'))
})

export default routes
