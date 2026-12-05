import type { Env, Reviewer } from './env'
import { parseCookie, randomId, serializeCookie } from './util'

export const SESSION_COOKIE = 'svdb_sid'
export const OAUTH_STATE_COOKIE = 'svdb_oauth'
const SESSION_TTL_SECONDS = 7 * 24 * 3600

interface SessionJoinRow {
  github_id: number
  login: string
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
  const secure = new URL(request.url).protocol === 'https:'
  return {
    secure,
    sameSite: isCrossSite(env, request) ? 'None' : 'Lax',
  } as const
}

export async function currentReviewer(env: Env, request: Request): Promise<Reviewer | null> {
  const sid = parseCookie(request.headers.get('cookie'), SESSION_COOKIE)
  if (!sid) return null

  const row = await env.DB.prepare(
    `SELECT r.github_id, r.login, r.role
       FROM sessions s
       JOIN reviewers r ON r.github_id = s.github_id
      WHERE s.id = ? AND s.expires_at > ?`,
  )
    .bind(sid, Date.now())
    .first<SessionJoinRow>()

  return row ?? null
}

export async function createSession(env: Env, reviewer: Reviewer): Promise<string> {
  const sid = randomId(24)
  const now = Date.now()
  await env.DB.prepare('INSERT INTO sessions (id, github_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(sid, reviewer.github_id, now, now + SESSION_TTL_SECONDS * 1000)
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

export async function reviewerCount(env: Env): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS count FROM reviewers').first<{ count: number }>()
  return row?.count ?? 0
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
