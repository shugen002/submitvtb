import { Hono } from 'hono'
import type { AppEnv } from '../env'
import { appendAudit } from '../auth'
import { fetchGitHubUser } from '../github'
import { ApiError, readJson } from '../util'

const routes = new Hono<AppEnv>()

routes.use('*', async (c, next) => {
  const reviewer = c.get('reviewer')
  if (!reviewer) throw new ApiError(401, 'unauthorized', '请先登录 / login required')
  if (reviewer.role !== 'admin') throw new ApiError(403, 'forbidden', '需要管理员权限 / admin only')
  await next()
})

interface ReviewerRow {
  github_id: number
  login: string
  role: 'reviewer' | 'admin'
  created_at: number
  created_by: string | null
}

routes.get('/reviewers', async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT github_id, login, role, created_at, created_by FROM reviewers ORDER BY created_at',
  ).all<ReviewerRow>()

  return c.json({
    items: rows.results.map((row) => ({
      githubId: row.github_id,
      login: row.login,
      role: row.role,
      createdAt: row.created_at,
      createdBy: row.created_by,
    })),
  })
})

routes.post('/reviewers', async (c) => {
  const body = await readJson<{ login?: string; role?: string }>(c.req.raw)
  const role = body.role === 'admin' ? 'admin' : 'reviewer'

  if (!body.login || !/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(body.login)) {
    throw new ApiError(400, 'invalid_login', 'GitHub 用户名格式错误 / invalid GitHub login')
  }

  const user = await fetchGitHubUser(body.login)
  const reviewer = c.get('reviewer')

  await c.env.DB.prepare(
    `INSERT INTO reviewers (github_id, login, role, created_at, created_by)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (github_id) DO UPDATE SET login = excluded.login, role = excluded.role`,
  )
    .bind(user.id, user.login, role, Date.now(), reviewer?.login ?? 'unknown')
    .run()

  await appendAudit(c.env, reviewer?.login ?? 'unknown', 'reviewer.upsert', null, {
    login: user.login,
    role,
  })

  return c.json({ ok: true, githubId: user.id, login: user.login, role })
})

routes.delete('/reviewers/:id', async (c) => {
  const githubId = Number(c.req.param('id'))
  if (!Number.isInteger(githubId)) throw new ApiError(400, 'invalid_id', 'id 无效 / invalid id')

  const target = await c.env.DB.prepare('SELECT github_id, login, role FROM reviewers WHERE github_id = ?')
    .bind(githubId)
    .first<ReviewerRow>()
  if (!target) throw new ApiError(404, 'not_found', '该审核员不存在 / no such reviewer')

  if (target.role === 'admin') {
    const admins = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM reviewers WHERE role = 'admin'").first<{
      count: number
    }>()
    if ((admins?.count ?? 0) <= 1) {
      throw new ApiError(400, 'last_admin', '至少保留一名管理员 / cannot remove the last admin')
    }
  }

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM reviewers WHERE github_id = ?').bind(githubId),
    c.env.DB.prepare('DELETE FROM sessions WHERE github_id = ?').bind(githubId),
  ])

  await appendAudit(c.env, c.get('reviewer')?.login ?? 'unknown', 'reviewer.remove', null, {
    login: target.login,
  })

  return c.json({ ok: true })
})

routes.get('/audit', async (c) => {
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? '50') || 50))
  const rows = await c.env.DB.prepare(
    'SELECT id, at, actor, action, submission_id, detail FROM audit_log ORDER BY at DESC LIMIT ?',
  )
    .bind(limit)
    .all<{ id: number; at: number; actor: string; action: string; submission_id: string | null; detail: string | null }>()

  return c.json({
    items: rows.results.map((row) => ({
      id: row.id,
      at: row.at,
      actor: row.actor,
      action: row.action,
      submissionId: row.submission_id,
      detail: row.detail ? JSON.parse(row.detail) : null,
    })),
  })
})

export default routes
