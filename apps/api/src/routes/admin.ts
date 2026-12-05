import { Hono } from 'hono'
import type { AppEnv } from '../env'
import { ApiError, readJson } from '../util'

const routes = new Hono<AppEnv>()

routes.use('*', async (c, next) => {
  const reviewer = c.get('reviewer')
  if (!reviewer) throw new ApiError(401, 'unauthorized', '请先登录 / login required')
  if (reviewer.role !== 'admin') throw new ApiError(403, 'forbidden', '需要管理员权限 / admin only')
  await next()
})

interface ReasonRow {
  id: number
  kind: 'observe' | 'reject'
  label: string
  sort: number
  active: number
}

routes.get('/reasons', async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT id, kind, label, sort, active FROM review_reasons ORDER BY kind, sort, id',
  ).all<ReasonRow>()

  return c.json({
    items: rows.results.map((row) => ({
      id: row.id,
      kind: row.kind,
      label: row.label,
      sort: row.sort,
      active: !!row.active,
    })),
  })
})

routes.post('/reasons', async (c) => {
  const body = await readJson<{ kind?: string; label?: string }>(c.req.raw)
  if (body.kind !== 'observe' && body.kind !== 'reject') {
    throw new ApiError(400, 'invalid_kind', '类型只能是观察或拒绝 / kind must be observe or reject')
  }
  const label = (body.label ?? '').trim()
  if (label.length < 2) throw new ApiError(400, 'invalid_label', '理由太短 / label is too short')
  if (label.length > 100) throw new ApiError(400, 'invalid_label', '理由太长 / label is too long')

  const max = await c.env.DB.prepare('SELECT COALESCE(MAX(sort), 0) AS sort FROM review_reasons WHERE kind = ?')
    .bind(body.kind)
    .first<{ sort: number }>()

  await c.env.DB.prepare('INSERT INTO review_reasons (kind, label, sort, active) VALUES (?, ?, ?, 1)')
    .bind(body.kind, label, (max?.sort ?? 0) + 10)
    .run()

  return c.json({ ok: true }, 201)
})

routes.post('/reasons/:id', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id)) throw new ApiError(400, 'invalid_id', 'id 无效 / invalid id')

  const body = await readJson<{ label?: string; active?: boolean }>(c.req.raw)
  const label = typeof body.label === 'string' ? body.label.trim() : undefined
  if (label !== undefined && (label.length < 2 || label.length > 100)) {
    throw new ApiError(400, 'invalid_label', '理由长度不合法 / invalid label length')
  }

  await c.env.DB.prepare(
    'UPDATE review_reasons SET label = COALESCE(?, label), active = COALESCE(?, active) WHERE id = ?',
  )
    .bind(label ?? null, body.active === undefined ? null : body.active ? 1 : 0, id)
    .run()

  return c.json({ ok: true })
})

routes.delete('/reasons/:id', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id)) throw new ApiError(400, 'invalid_id', 'id 无效 / invalid id')

  await c.env.DB.prepare('DELETE FROM review_reasons WHERE id = ?').bind(id).run()
  return c.json({ ok: true })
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
