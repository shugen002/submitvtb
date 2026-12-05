import type { Env, Reviewer } from './env'
import { parseCookie, randomId, serializeCookie } from './util'

export const SESSION_COOKIE = 'svdb_sid'
export const OAUTH_STATE_COOKIE = 'svdb_oauth'
const SESSION_TTL_SECONDS = 7 * 24 * 3600

interface SessionRow {
  github_id: number
  login: string | null
  role: 'reviewer' | 'admin'
}

function isCrossSite(env: Env, request: Request): boolean {
  try {
    return new URL(env.PUBLIC_ORIGIN).host !== new URL(request.url).host
  } catch {
    return false
  }
}

export function cookieOptions(env: Env, request: Request) {
  let publicHost = ''
  try {
    publicHost = new URL(env.PUBLIC_ORIGIN).hostname
  } catch {
    // ignore
  }

  // Local dev: wrangler rewrites the request host to the route pattern, so a
  // host comparison would wrongly look cross-site. SameSite=None also needs
  // Secure, which the http://localhost page cannot satisfy.
  if (publicHost === 'localhost' || publicHost === '127.0.0.1') {
    return { secure: false, sameSite: 'Lax' } as const
  }

  const secure = new URL(request.url).protocol === 'https:'
  return {
    secure,
    sameSite: isCrossSite(env, request) ? 'None' : 'Lax',
  } as const
}

/** The session carries the role GitHub reported at login time. */
export async function currentReviewer(env: Env, request: Request): Promise<Reviewer | null> {
  const sid = parseCookie(request.headers.get('cookie'), SESSION_COOKIE)
  if (!sid) return null

  const row = await env.DB.prepare(
    'SELECT github_id, login, role FROM sessions WHERE id = ? AND expires_at > ?',
  )
    .bind(sid, Date.now())
    .first<SessionRow>()

  if (!row?.login) return null
  return { github_id: row.github_id, login: row.login, role: row.role }
}

export async function createSession(env: Env, reviewer: Reviewer): Promise<string> {
  const sid = randomId(24)
  const now = Date.now()
  await env.DB.prepare(
    'INSERT INTO sessions (id, github_id, login, role, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(sid, reviewer.github_id, reviewer.login, reviewer.role, now, now + SESSION_TTL_SECONDS * 1000)
    .run()
  return sid
}

export async function destroySession(env: Env, request: Request): Promise<void> {
  const sid = parseCookie(request.headers.get('cookie'), SESSION_COOKIE)
  if (!sid) return
  await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sid).run()
}

export function sessionCookie(env: Env, request: Request, sid: string): string {
  return serializeCookie(SESSION_COOKIE, sid, { ...cookieOptions(env, request), maxAge: SESSION_TTL_SECONDS })
}

export function clearSessionCookie(env: Env, request: Request): string {
  return serializeCookie(SESSION_COOKIE, '', { ...cookieOptions(env, request), maxAge: 0 })
}

export async function appendAudit(
  env: Env,
  actor: string,
  action: string,
  submissionId: string | null,
  detail?: unknown,
): Promise<void> {
  await env.DB.prepare('INSERT INTO audit_log (at, actor, action, submission_id, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(Date.now(), actor, action, submissionId, detail === undefined ? null : JSON.stringify(detail))
    .run()
}
