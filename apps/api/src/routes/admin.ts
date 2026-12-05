import { Hono } from 'hono'
import type { AppEnv } from '../env'
import { ApiError } from '../util'

const routes = new Hono<AppEnv>()

routes.use('*', async (c, next) => {
  const reviewer = c.get('reviewer')
  if (!reviewer) throw new ApiError(401, 'unauthorized', '请先登录 / login required')
  if (reviewer.role !== 'admin') throw new ApiError(403, 'forbidden', '需要管理员权限 / admin only')
  await next()
})

/**
 * There is no reviewer CRUD: who may review is decided by GitHub at login
 * (dd-center membership, or vdb collaborator access). This page only exposes
 * the audit trail and lets an admin double check the policy in effect.
 */
routes.get('/policy', (c) => {
  return c.json({
    org: c.env.AUTH_ORG,
    repo: `${c.env.GITHUB_OWNER}/${c.env.GITHUB_REPO}`,
    rule: 'dd-center 组织成员，或 vdb 仓库协作者（read 及以上）可以登录审核台',
    adminRule: '仓库 admin / maintain 权限对应管理员',
  })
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
