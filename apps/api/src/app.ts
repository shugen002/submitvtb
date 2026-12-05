import { Hono } from 'hono'
import { cors } from 'hono/cors'
import type { AppEnv } from './env'
import { currentReviewer } from './auth'
import { ApiError } from './util'
import { GitHubError, githubStatus } from './github'
import publicRoutes from './routes/public'
import authRoutes from './routes/auth'
import reviewRoutes from './routes/review'
import adminRoutes from './routes/admin'

function allowedOrigins(env: AppEnv['Bindings']): string[] {
  const origins = [env.PUBLIC_ORIGIN]

  // Local development only: the Vite dev server proxies /api, which rewrites
  // the Origin header to the upstream (127.0.0.1:8787).
  try {
    const host = new URL(env.PUBLIC_ORIGIN).hostname
    if (host === 'localhost' || host === '127.0.0.1') {
      origins.push(
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:8787',
        'http://127.0.0.1:8787',
      )
    }
  } catch {
    // ignore malformed PUBLIC_ORIGIN
  }

  return [...new Set(origins.filter(Boolean).map((origin) => origin.replace(/\/$/, '')))]
}

function isLocalhost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1'
}

function isAllowedOrigin(env: AppEnv['Bindings'], request: Request, origin: string): boolean {
  if (allowedOrigins(env).includes(origin)) return true

  try {
    const parsed = new URL(origin)
    // Same-origin as seen by the Worker (works in dev where wrangler rewrites
    // the host to the route pattern, and in prod where Pages and /api share a host).
    if (parsed.host === new URL(request.url).host) return true

    // Local dev fallback (Vite proxy).
    if (isLocalhost(new URL(env.PUBLIC_ORIGIN).hostname) && isLocalhost(parsed.hostname)) return true
  } catch {
    return false
  }

  return false
}

export function createApp() {
  const app = new Hono<AppEnv>()

  app.use('/api/*', async (c, next) => {
    c.set('reviewer', await currentReviewer(c.env, c.req.raw))
    await next()
  })

  app.use('/api/*', (c, next) =>
    cors({
      origin: (origin) => (allowedOrigins(c.env).includes(origin) ? origin : undefined),
      credentials: true,
      allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowHeaders: ['content-type'],
      maxAge: 600,
    })(c, next),
  )

  // Cookie-authenticated writes must come from our own origin. Browsers send
  // Origin on every cross-site POST; curl does not, and has no cookie.
  // `wrangler dev` rewrites the request host to the configured route, so the
  // same-origin check compares hosts rather than the exact PUBLIC_ORIGIN.
  app.use('/api/*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.method !== 'OPTIONS') {
      const origin = c.req.header('origin')
      if (origin && !isAllowedOrigin(c.env, c.req.raw, origin)) {
        throw new ApiError(403, 'bad_origin', `来源不被允许 / origin not allowed: ${origin}`)
      }
    }
    await next()
  })

  app.get('/api/health', async (c) => {
    const github = await githubStatus(c.env)
    return c.json({ ok: true, now: Date.now(), github })
  })
  app.route('/api', publicRoutes)
  app.route('/api/auth', authRoutes)
  app.route('/api/review', reviewRoutes)
  app.route('/api/admin', adminRoutes)

  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not Found' } }, 404))

  app.onError(async (error, c) => {
    if (error instanceof ApiError) {
      return c.json(
        { error: { code: error.code, message: error.message, details: error.details ?? null } },
        error.status as never,
      )
    }
    if (error instanceof GitHubError) {
      console.error('github error', error.status, error.endpoint, error.body)

      let detail = ''
      try {
        const parsed = JSON.parse(error.body) as { message?: string; errors?: { message?: string }[] }
        detail = [parsed.message, ...(parsed.errors ?? []).map((item) => item.message)]
          .filter(Boolean)
          .join('; ')
      } catch {
        // non-JSON body
      }

      // Keep the last failure where an operator can read it without log access.
      try {
        await c.env.CACHE.put(
          'diag:github:last',
          JSON.stringify({
            at: Date.now(),
            status: error.status,
            endpoint: error.endpoint,
            message: detail || error.body.slice(0, 300),
          }),
          { expirationTtl: 3600 },
        )
      } catch {
        // diagnostics must never mask the real error
      }

      const message =
        error.status === 401
          ? 'GITHUB_TOKEN 无效或已过期 / GitHub token is invalid or expired'
          : error.status === 403
            ? 'GitHub 拒绝访问：权限不足或触发限流 / forbidden by GitHub'
            : error.status === 404
              ? `GitHub 上找不到 ${error.endpoint} / not found`
              : `GitHub API 调用失败 (${error.status})${detail ? `：${detail}` : ''}`

      return c.json({ error: { code: 'github_error', message, details: { endpoint: error.endpoint } } }, 502)
    }
    console.error('unhandled error', error)
    return c.json({ error: { code: 'internal', message: '服务器内部错误 / internal error' } }, 500)
  })

  return app
}

export default createApp()
