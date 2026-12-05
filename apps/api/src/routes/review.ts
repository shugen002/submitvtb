import { Hono } from 'hono'
import {
  applyChanges,
  diffDocument,
  validateFiles,
  vtbPath,
  type FileChange,
  type ValidationIssue,
  type VtbFile,
} from '@submit-vdb/vdb'
import type { AppEnv } from '../env'
import { loadDataset, patchDatasetCache } from '../dataset'
import { commitFiles, GitHubClient } from '../github'
import { buildCommitMessage, type CommitContext } from '../commit-message'
import { appendAudit } from '../auth'
import { ApiError, readJson } from '../util'

const routes = new Hono<AppEnv>()

type Status = 'pending' | 'observed' | 'approved' | 'rejected'

interface SubmissionRow {
  id: string
  case_no: string
  note: string | null
  contact: string | null
  status: Status
  created_at: number
  decided_at: number | null
  decided_by: string | null
  decision_note: string | null
  decision_reasons: string | null
  commit_sha: string | null
  ip: string | null
  extra_note: string | null
  change_count?: number
}

interface ChangeRow {
  id: number
  submission_id: string
  file: string
  action: 'put' | 'delete'
  content: string | null
  base_blob_sha: string | null
  result: 'pending' | 'applied' | 'skipped' | 'conflict'
}

interface ReasonRow {
  id: number
  kind: 'observe' | 'reject'
  label: string
  sort: number
  active: number
}

routes.use('*', async (c, next) => {
  if (!c.get('reviewer')) throw new ApiError(401, 'unauthorized', '请先登录 / login required')
  await next()
})

function toSummary(row: SubmissionRow) {
  return {
    id: row.id,
    caseNo: row.case_no,
    note: row.note,
    contact: row.contact,
    status: row.status,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    decidedBy: row.decided_by,
    decisionNote: row.decision_note,
    decisionReasons: row.decision_reasons ? (JSON.parse(row.decision_reasons) as string[]) : [],
    commitSha: row.commit_sha,
    ip: row.ip,
    extraNote: row.extra_note,
    changeCount: row.change_count ?? 0,
  }
}

async function getSubmission(env: AppEnv['Bindings'], id: string): Promise<SubmissionRow | null> {
  return env.DB.prepare(
    `SELECT id, case_no, note, contact, status, created_at, decided_at, decided_by, decision_note,
            decision_reasons, commit_sha, ip, extra_note,
            (SELECT COUNT(*) FROM changes c WHERE c.submission_id = submissions.id) AS change_count
       FROM submissions WHERE id = ?`,
  )
    .bind(id)
    .first<SubmissionRow>()
}

async function getChanges(env: AppEnv['Bindings'], id: string): Promise<ChangeRow[]> {
  const result = await env.DB.prepare(
    'SELECT id, submission_id, file, action, content, base_blob_sha, result FROM changes WHERE submission_id = ? ORDER BY file',
  )
    .bind(id)
    .all<ChangeRow>()
  return result.results
}

function validateMerged(files: Record<string, VtbFile>, changes: FileChange[]): ValidationIssue[] {
  const strictFiles = changes.filter((change) => change.action === 'put').map((change) => change.file)
  return validateFiles(applyChanges(files, changes), { strictFiles })
}

function readReasons(body: { reasons?: unknown }, max = 10): string[] {
  if (!Array.isArray(body.reasons)) return []
  return body.reasons
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, max)
}

routes.get('/reasons', async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT id, kind, label, sort, active FROM review_reasons WHERE active = 1 ORDER BY kind, sort, id',
  ).all<ReasonRow>()

  const gather = (kind: ReasonRow['kind']) =>
    rows.results.filter((row) => row.kind === kind).map((row) => ({ id: row.id, label: row.label }))

  return c.json({ observe: gather('observe'), reject: gather('reject') })
})

routes.get('/submissions', async (c) => {
  const status = c.req.query('status') ?? 'pending'
  if (!['pending', 'observed', 'approved', 'rejected', 'all'].includes(status)) {
    throw new ApiError(400, 'invalid_status', '未知状态 / unknown status')
  }
  const page = Math.max(1, Number(c.req.query('page') ?? '1') || 1)
  const pageSize = Math.min(100, Math.max(1, Number(c.req.query('pageSize') ?? '20') || 20))

  const where = status === 'all' ? '' : 'WHERE s.status = ?'
  const bindings: unknown[] = status === 'all' ? [] : [status]

  const rows = await c.env.DB.prepare(
    `SELECT s.id, s.case_no, s.note, s.contact, s.status, s.created_at, s.decided_at, s.decided_by,
            s.decision_note, s.decision_reasons, s.commit_sha, s.ip, s.extra_note,
            (SELECT COUNT(*) FROM changes c WHERE c.submission_id = s.id) AS change_count
       FROM submissions s
       ${where}
      ORDER BY s.created_at DESC
      LIMIT ? OFFSET ?`,
  )
    .bind(...bindings, pageSize, (page - 1) * pageSize)
    .all<SubmissionRow>()

  const totalRow = await c.env.DB.prepare(`SELECT COUNT(*) AS count FROM submissions s ${where}`)
    .bind(...bindings)
    .first<{ count: number }>()

  return c.json({
    total: totalRow?.count ?? 0,
    page,
    pageSize,
    items: rows.results.map(toSummary),
  })
})

routes.get('/submissions/:id', async (c) => {
  const id = c.req.param('id')
  const submission = await getSubmission(c.env, id)
  if (!submission) throw new ApiError(404, 'not_found', '提交不存在 / no such submission')

  const changes = await getChanges(c.env, id)
  const dataset = await loadDataset(c.env)
  const client = new GitHubClient(c.env)
  const currents = await Promise.all(changes.map((change) => client.file(vtbPath(change.file))))

  const pendingChanges: FileChange[] = changes.map((change) =>
    change.action === 'put'
      ? { file: change.file, action: 'put', content: JSON.parse(change.content ?? '{}') as VtbFile }
      : { file: change.file, action: 'delete' },
  )
  const issues = validateMerged(dataset.files, pendingChanges)

  return c.json({
    submission: toSummary(submission),
    changes: changes.map((change, index) => {
      const current = currents[index]
      const content = change.content ? (JSON.parse(change.content) as VtbFile) : undefined
      const base = dataset.files[change.file]
      // A null base sha means the file did not exist when the change was made;
      // if it exists now, somebody else created it in the meantime. Already
      // decided changes are not conflicts any more.
      const drift =
        change.result === 'pending' &&
        (change.base_blob_sha === null ? current !== null : (current?.sha ?? null) !== change.base_blob_sha)
      return {
        file: change.file,
        action: change.action,
        content: content ?? null,
        result: change.result,
        existed: !!base,
        baseBlobSha: change.base_blob_sha,
        currentSha: current?.sha ?? null,
        conflict: drift,
        diff: diffDocument(base, change.action === 'delete' ? undefined : content ?? {}),
      }
    }),
    issues,
    canApprove: issues.every((issue) => issue.severity !== 'error'),
  })
})

routes.post('/submissions/:id/approve', async (c) => {
  const reviewer = c.get('reviewer')
  if (!reviewer) throw new ApiError(401, 'unauthorized', '请先登录 / login required')

  const id = c.req.param('id')
  const body = await readJson<{ resolution?: Record<string, 'overwrite' | 'skip'>; note?: string }>(c.req.raw)

  const submission = await getSubmission(c.env, id)
  if (!submission) throw new ApiError(404, 'not_found', '提交不存在 / no such submission')
  if (submission.status !== 'pending' && submission.status !== 'observed') {
    throw new ApiError(409, 'already_decided', '该提交已被处理 / already decided')
  }

  const changes = await getChanges(c.env, id)
  const dataset = await loadDataset(c.env)
  const client = new GitHubClient(c.env)
  const currents = await Promise.all(changes.map((change) => client.file(vtbPath(change.file))))

  const accepted: FileChange[] = []
  const skipped: { file: string; reason: string }[] = []
  const conflicts: { file: string; currentSha: string | null }[] = []

  changes.forEach((change, index) => {
    const current = currents[index]
    const drift =
      change.base_blob_sha === null ? current !== null : (current?.sha ?? null) !== change.base_blob_sha

    if (drift) {
      const decision = body.resolution?.[change.file]
      if (decision === 'skip') {
        skipped.push({ file: change.file, reason: 'skipped_by_reviewer' })
        return
      }
      if (decision !== 'overwrite') {
        conflicts.push({ file: change.file, currentSha: current?.sha ?? null })
        return
      }
    }

    if (change.action === 'delete') {
      if (!current) {
        skipped.push({ file: change.file, reason: 'already_deleted' })
        return
      }
      accepted.push({ file: change.file, action: 'delete' })
      return
    }

    accepted.push({ file: change.file, action: 'put', content: JSON.parse(change.content ?? '{}') as VtbFile })
  })

  if (conflicts.length) {
    throw new ApiError(
      409,
      'conflict',
      `有 ${conflicts.length} 个文件在提交后被修改 / files changed since submission`,
      { conflicts },
    )
  }

  const issues = validateMerged(dataset.files, accepted)
  const errors = issues.filter((issue) => issue.severity === 'error')
  if (errors.length) {
    throw new ApiError(409, 'validation_failed', '合并后的数据未通过校验 / merged dataset failed validation', {
      issues,
    })
  }

  let commitSha: string | null = null
  if (accepted.length) {
    const entries: CommitContext[] = accepted.map((change) => {
      const index = changes.findIndex((row) => row.file === change.file)
      const currentText = index >= 0 ? currents[index]?.text : undefined

      let before: VtbFile | undefined
      if (change.action === 'delete' && currentText) {
        try {
          before = JSON.parse(currentText) as VtbFile
        } catch {
          before = undefined
        }
      }

      return {
        file: change.file,
        action: change.action,
        existed: !!dataset.files[change.file],
        before,
        after: change.content,
      }
    })

    const files = accepted.map((change) => ({
      path: vtbPath(change.file),
      content: change.action === 'delete' ? null : `${JSON.stringify(change.content, null, 2)}\n`,
    }))

    const message = buildCommitMessage(reviewer.login, submission.case_no, entries, body.note)
    const result = await commitFiles(c.env, files, message)
    commitSha = 'commit' in result ? result.commit : null
  }

  const now = Date.now()
  const appliedFiles = new Set(accepted.map((change) => change.file))
  const statements = [
    ...changes.map((change) =>
      c.env.DB.prepare('UPDATE changes SET result = ? WHERE id = ?').bind(
        appliedFiles.has(change.file) ? 'applied' : 'skipped',
        change.id,
      ),
    ),
    c.env.DB.prepare(
      `UPDATE submissions SET status = 'approved', decided_at = ?, decided_by = ?, decision_note = ?,
              decision_reasons = NULL, commit_sha = ?
        WHERE id = ? AND status IN ('pending', 'observed')`,
    ).bind(now, reviewer.login, body.note ?? null, commitSha, id),
  ]
  await c.env.DB.batch(statements)

  await patchDatasetCache(c.env, accepted)
  await appendAudit(c.env, reviewer.login, 'approve', id, {
    commitSha,
    applied: accepted.map((change) => change.file),
    skipped,
  })

  return c.json({ ok: true, commitSha, applied: accepted.map((change) => `${change.file}.json`), skipped })
})

routes.post('/submissions/:id/observe', async (c) => {
  const reviewer = c.get('reviewer')
  if (!reviewer) throw new ApiError(401, 'unauthorized', '请先登录 / login required')

  const id = c.req.param('id')
  const body = await readJson<{ reasons?: unknown; note?: string }>(c.req.raw)
  const reasons = readReasons(body)
  const note = (body.note ?? '').trim()

  if (!reasons.length && note.length < 3) {
    throw new ApiError(400, 'reason_required', '请选择或填写观察原因 / a reason is required')
  }

  const submission = await getSubmission(c.env, id)
  if (!submission) throw new ApiError(404, 'not_found', '提交不存在 / no such submission')
  if (submission.status !== 'pending' && submission.status !== 'observed') {
    throw new ApiError(409, 'already_decided', '该提交已被处理 / already decided')
  }

  const now = Date.now()
  await c.env.DB.prepare(
    `UPDATE submissions SET status = 'observed', decided_at = ?, decided_by = ?, decision_note = ?, decision_reasons = ?
      WHERE id = ? AND status IN ('pending', 'observed')`,
  )
    .bind(now, reviewer.login, note || null, JSON.stringify(reasons), id)
    .run()

  await appendAudit(c.env, reviewer.login, 'observe', id, { reasons, note: note || undefined })
  return c.json({ ok: true })
})

routes.post('/submissions/:id/reject', async (c) => {
  const reviewer = c.get('reviewer')
  if (!reviewer) throw new ApiError(401, 'unauthorized', '请先登录 / login required')

  const id = c.req.param('id')
  const body = await readJson<{ reasons?: unknown; note?: string }>(c.req.raw)
  const reasons = readReasons(body)
  const note = (body.note ?? '').trim()

  if (!reasons.length && note.length < 3) {
    throw new ApiError(400, 'reason_required', '请选择或填写拒绝理由 / a reason is required')
  }

  const submission = await getSubmission(c.env, id)
  if (!submission) throw new ApiError(404, 'not_found', '提交不存在 / no such submission')
  if (submission.status !== 'pending' && submission.status !== 'observed') {
    throw new ApiError(409, 'already_decided', '该提交已被处理 / already decided')
  }

  const now = Date.now()
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE submissions SET status = 'rejected', decided_at = ?, decided_by = ?, decision_note = ?, decision_reasons = ?
        WHERE id = ? AND status IN ('pending', 'observed')`,
    ).bind(now, reviewer.login, note || null, JSON.stringify(reasons), id),
    c.env.DB.prepare("UPDATE changes SET result = 'skipped' WHERE submission_id = ?").bind(id),
  ])

  await appendAudit(c.env, reviewer.login, 'reject', id, { reasons, note: note || undefined })
  return c.json({ ok: true })
})

export default routes
