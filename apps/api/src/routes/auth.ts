import { Hono } from 'hono'
import type { AppEnv } from '../env'
import {
  clearSessionCookie,
  cookieOptions,
  createSession,
  currentReviewer,
  destroySession,
  OAUTH_STATE_COOKIE,
  sessionCookie,
} from '../auth'
import { authorizeUser } from '../authorize'
import { exchangeOAuthCode, fetchOAuthUser } from '../github'
import { ApiError, parseCookie, randomId, serializeCookie } from '../util'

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
  const clientId = (c.env.GITHUB_OAUTH_CLIENT_ID ?? '').trim()
  const clientSecret = (c.env.GITHUB_OAUTH_CLIENT_SECRET ?? '').trim()
  if (!clientId || !clientSecret) {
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
  authorize.searchParams.set('client_id', clientId)
  authorize.searchParams.set('redirect_uri', redirectUri)
  // read:org lets GitHub answer "is this user in dd-center" for the user themself.
  authorize.searchParams.set('scope', 'read:user read:org')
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

  // Authorization comes from GitHub itself: dd-center member, or a collaborator
  // on the vdb repository. There is no local allow-list to maintain.
  const decision = await authorizeUser(c.env, user, token)

  if (!decision.allowed || !decision.role) {
    const login = `${c.env.PUBLIC_ORIGIN.replace(/\/$/, '')}/login`
    const params = new URLSearchParams({ error: 'not_allowed', reason: decision.reason ?? '' })
    return c.redirect(`${login}?${params.toString()}`)
  }

  const reviewer = { github_id: user.id, login: user.login, role: decision.role }
  const sid = await createSession(c.env, reviewer)
  c.header('Set-Cookie', sessionCookie(c.env, c.req.raw, sid))

  return c.redirect(safeRedirect(c.env, target))
})

routes.get('/me', async (c) => {
  const reviewer = c.get('reviewer') ?? (await currentReviewer(c.env, c.req.raw))
  return c.json({
    reviewer,
    policy: {
      org: c.env.AUTH_ORG,
      repo: `${c.env.GITHUB_OWNER}/${c.env.GITHUB_REPO}`,
    },
  })
})

routes.post('/logout', async (c) => {
  await destroySession(c.env, c.req.raw)
  c.header('Set-Cookie', clearSessionCookie(c.env, c.req.raw))
  return c.json({ ok: true })
})

/**
 * Local development shortcut: `GET /api/auth/dev-login?login=tester`.
 * Only active when DEV_LOGIN=1; it skips GitHub entirely, so it must never be
 * enabled in production.
 */
routes.get('/dev-login', async (c) => {
  if (c.env.DEV_LOGIN !== '1') throw new ApiError(404, 'not_found', 'dev login disabled')

  const login = c.req.query('login') ?? 'dev'
  const role = c.req.query('role') === 'admin' ? 'admin' : 'reviewer'

  const reviewer = { github_id: 1, login, role: role as 'reviewer' | 'admin' }
  const sid = await createSession(c.env, reviewer)
  c.header('Set-Cookie', sessionCookie(c.env, c.req.raw, sid))
  return c.redirect(safeRedirect(c.env, c.req.query('redirect') ?? '/review'))
})

export default routes
