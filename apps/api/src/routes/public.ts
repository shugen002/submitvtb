import { Hono } from 'hono'
import {
  applyChanges,
  DEFAULT_UUID_NAMESPACE,
  normalizeFilename,
  parseVtb,
  validateFiles,
  vtbPath,
  type FileChange,
  type ValidationIssue,
  type VtbFile,
} from '@submit-vdb/vdb'
import type { AppEnv } from '../env'
import { getLinkSyntax, loadDataset } from '../dataset'
import { extractAccounts, findAccountConflicts } from '../conflicts'
import { GitHubClient } from '../github'
import { verifyTurnstile } from '../turnstile'
import {
  ApiError,
  assertOptionalString,
  caseNumber,
  clientIp,
  randomId,
  readJson,
  sha256Hex,
} from '../util'

const routes = new Hono<AppEnv>()

const MAX_CHANGES = 25
const MAX_CONTENT_BYTES = 64 * 1024

interface RawChange {
  file?: unknown
  action?: unknown
  content?: unknown
  baseBlobSha?: unknown
}

interface SubmissionInput {
  note?: unknown
  contact?: unknown
  extraNote?: unknown
  turnstileToken?: unknown
  changes?: unknown
}

function displayName(file: string, content: VtbFile): string {
  try {
    const parsed = parseVtb(file, content, DEFAULT_UUID_NAMESPACE)
    const lang = parsed.name.default
    const value = lang ? parsed.name[lang] : undefined
    if (typeof value === 'string' && value) return value
  } catch {
    // fall through to filename
  }
  return file
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function rateLimit(env: AppEnv['Bindings'], ip: string): Promise<void> {
  const limit = Number(env.RATE_LIMIT_PER_HOUR || '30')
  if (!Number.isFinite(limit) || limit <= 0) return

  const hour = Math.floor(Date.now() / 3_600_000)
  const ipHash = (await sha256Hex(ip)).slice(0, 24)
  const key = `rl:${hour}:${ipHash}`
  const used = Number((await env.CACHE.get(key)) ?? '0')
  if (used >= limit) {
    throw new ApiError(429, 'rate_limited', '提交过于频繁，请稍后再试 / too many submissions, try again later')
  }
  await env.CACHE.put(key, String(used + 1), { expirationTtl: 3600 })
}

routes.get('/meta', async (c) => {
  const [dataset, linkSyntax] = await Promise.all([loadDataset(c.env), getLinkSyntax(c.env)])
  return c.json({
    siteName: c.env.SITE_NAME,
    turnstileSiteKey: c.env.TURNSTILE_SITE_KEY,
    platforms: Object.keys(linkSyntax),
    linkSyntax,
    repo: `${c.env.GITHUB_OWNER}/${c.env.GITHUB_REPO}`,
    branch: c.env.GITHUB_BRANCH,
    stats: { entries: Object.keys(dataset.files).length, snapshotAt: dataset.fetchedAt },
  })
})

routes.get('/vtbs', async (c) => {
  const dataset = await loadDataset(c.env)
  const query = (c.req.query('q') ?? '').trim().toLowerCase()
  const keys = query.split(/\s+/).filter(Boolean)
  const page = Math.max(1, Number(c.req.query('page') ?? '1') || 1)
  const pageSize = Math.min(100, Math.max(1, Number(c.req.query('pageSize') ?? '30') || 30))

  const items = Object.entries(dataset.files)
    .map(([file, content]) => {
      const haystack = `${file} ${JSON.stringify(content)}`.toLowerCase()
      return { file, content, match: keys.length === 0 || keys.every((key) => haystack.includes(key)) }
    })
    .filter((entry) => entry.match)
    .sort((a, b) => a.file.localeCompare(b.file, 'zh-Hans-CN'))

  const total = items.length
  const slice = items.slice((page - 1) * pageSize, page * pageSize)

  return c.json({
    total,
    page,
    pageSize,
    items: slice.map(({ file, content }) => ({
      file,
      name: displayName(file, content),
      names: content.name ?? {},
      type: content.type ?? 'vtuber',
      bot: !!content.bot,
      group: content.group ?? null,
      accounts: Object.values(content.accounts ?? {}).flat().length,
    })),
    snapshotAt: dataset.fetchedAt,
  })
})

routes.get('/groups', async (c) => {
  const dataset = await loadDataset(c.env)
  const items = Object.entries(dataset.files)
    .filter(([, content]) => content.type === 'group')
    .map(([file]) => file)
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
  return c.json({ items })
})

/** Used by the editor to derive a non-colliding identifier. */
routes.get('/lookup', async (c) => {
  const raw = c.req.query('file') ?? ''
  const normalized = normalizeFilename(raw)
  if (!normalized.ok) {
    return c.json({ file: raw, exists: false, valid: false, error: normalized.error })
  }

  const dataset = await loadDataset(c.env)
  return c.json({
    file: normalized.file,
    exists: Object.prototype.hasOwnProperty.call(dataset.files, normalized.file),
    valid: true,
  })
})

routes.get('/vtbs/:file', async (c) => {
  const raw = c.req.param('file')
  const normalized = normalizeFilename(raw)
  if (!normalized.ok) throw new ApiError(400, 'invalid_filename', normalized.error)

  const client = new GitHubClient(c.env)
  const file = await client.file(vtbPath(normalized.file))
  if (!file) throw new ApiError(404, 'not_found', `条目不存在 / no such entry: ${normalized.file}`)

  let content: VtbFile
  try {
    content = JSON.parse(file.text) as VtbFile
  } catch {
    throw new ApiError(502, 'invalid_repo_file', `仓库中的文件不是合法 JSON: ${normalized.file}.json`)
  }

  return c.json({ file: normalized.file, sha: file.sha, content })
})

routes.post('/submissions', async (c) => {
  const input = await readJson<SubmissionInput>(c.req.raw)
  const ip = clientIp(c.req.raw)

  await verifyTurnstile(c.env, typeof input.turnstileToken === 'string' ? input.turnstileToken : undefined, ip)
  await rateLimit(c.env, ip)

  const note = assertOptionalString(input.note, 'note', 2000)
  const contact = assertOptionalString(input.contact, 'contact', 200)

  if (!Array.isArray(input.changes) || input.changes.length === 0) {
    throw new ApiError(400, 'no_changes', '至少需要一个改动 / at least one change required')
  }
  if (input.changes.length > MAX_CHANGES) {
    throw new ApiError(400, 'too_many_changes', `一次最多 ${MAX_CHANGES} 个文件 / too many files`)
  }

  const dataset = await loadDataset(c.env)
  const seen = new Set<string>()
  const changes: FileChange[] = []

  for (const raw of input.changes as RawChange[]) {
    if (!isPlainObject(raw)) throw new ApiError(400, 'invalid_change', '改动格式错误 / invalid change')
    if (typeof raw.file !== 'string') throw new ApiError(400, 'invalid_change', '缺少文件名 / missing file')

    const normalized = normalizeFilename(raw.file)
    if (!normalized.ok) throw new ApiError(400, 'invalid_filename', normalized.error)
    const file = normalized.file
    if (seen.has(file)) throw new ApiError(400, 'duplicate_file', `重复的文件 / duplicated file: ${file}`)
    seen.add(file)

    const action = raw.action
    if (action !== 'put' && action !== 'delete') {
      throw new ApiError(400, 'invalid_change', `未知操作 / unknown action: ${String(action)}`)
    }

    if (action === 'delete') {
      if (!dataset.files[file]) {
        throw new ApiError(400, 'not_found', `条目不存在，无法删除 / no such entry: ${file}`)
      }
      changes.push({ file, action: 'delete' })
      continue
    }

    if (!isPlainObject(raw.content)) {
      throw new ApiError(400, 'invalid_change', `缺少内容 / missing content: ${file}`)
    }
    const payload = raw.content as VtbFile
    if (!isPlainObject(payload.name)) {
      throw new ApiError(400, 'invalid_change', `缺少 name 字段 / name is required: ${file}`)
    }
    if (JSON.stringify(payload).length > MAX_CONTENT_BYTES) {
      throw new ApiError(413, 'content_too_large', `内容过大 / content too large: ${file}`)
    }

    changes.push({
      file,
      action: 'put',
      content: payload,
      baseBlobSha: typeof raw.baseBlobSha === 'string' ? raw.baseBlobSha : undefined,
    })
  }

  const next = applyChanges(dataset.files, changes)
  const issues = validateFiles(next, {
    strictFiles: changes.filter((change) => change.action === 'put').map((change) => change.file),
  })
  const errors = issues.filter((issue) => issue.severity === 'error')
  if (errors.length) {
    throw new ApiError(422, 'validation_failed', '数据校验未通过 / validation failed', { issues })
  }

  // Remember the blob sha we are editing on top of, so the reviewer can detect
  // edits made between submission and approval. The web client sends it from
  // its own read; API clients that omit it get the value as of submission time.
  const missingSha = changes.filter((change) => dataset.files[change.file] && !change.baseBlobSha)
  if (missingSha.length) {
    const client = new GitHubClient(c.env)
    const files = await Promise.all(missingSha.map((change) => client.file(vtbPath(change.file))))
    missingSha.forEach((change, index) => {
      const file = files[index]
      if (file) change.baseBlobSha = file.sha
    })
  }

  const id = randomId(10)
  const caseNo = caseNumber()
  const ipHash = (await sha256Hex(ip)).slice(0, 32)
  const userAgent = (c.req.raw.headers.get('user-agent') ?? '').slice(0, 300)
  const now = Date.now()

  // Accounts already sitting in another in-flight or non-applied submission.
  // The author must acknowledge them with an extra note before we accept this.
  const accounts = changes
    .filter((change) => change.action === 'put' && change.content)
    .flatMap((change) => extractAccounts(change.content as VtbFile))
  const conflicts = await findAccountConflicts(c.env, accounts)
  const extraNote = assertOptionalString(input.extraNote, 'extraNote', 1000)

  if (conflicts.length && (!extraNote || extraNote.trim().length < 5)) {
    throw new ApiError(
      422,
      'account_conflict',
      '这些账号已有提交记录，请补充说明后再提交 / these accounts already have submissions, add an explanation',
      { conflicts },
    )
  }

  const statements = [
    c.env.DB.prepare(
      `INSERT INTO submissions (id, case_no, note, contact, status, created_at, ip, ip_hash, user_agent, extra_note)
       VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      caseNo,
      note ?? null,
      contact ?? null,
      now,
      ip.slice(0, 64),
      ipHash,
      userAgent,
      extraNote ?? null,
    ),
    ...changes.map((change) =>
      c.env.DB.prepare(
        'INSERT INTO changes (submission_id, file, action, content, base_blob_sha) VALUES (?, ?, ?, ?, ?)',
      ).bind(
        id,
        change.file,
        change.action,
        change.content ? JSON.stringify(change.content) : null,
        change.baseBlobSha ?? null,
      ),
    ),
  ]
  await c.env.DB.batch(statements)

  return c.json(
    {
      id,
      caseNo,
      createdAt: now,
      warnings: issues,
    },
    201,
  )
})

routes.get('/submissions/status', async (c) => {
  const raw = c.req.query('case') ?? c.req.query('code') ?? ''
  const caseNo = raw.trim().toUpperCase()
  if (!/^C-\d{6}-[A-Z0-9]{4}$/.test(caseNo)) {
    throw new ApiError(400, 'invalid_case', '编号格式错误，应为 C-YYMMDD-XXXX / invalid case number')
  }

  const submission = await c.env.DB.prepare(
    `SELECT id, case_no, status, note, created_at, decided_at, decision_note, decision_reasons, commit_sha
       FROM submissions WHERE case_no = ?`,
  )
    .bind(caseNo)
    .first<{
      id: string
      case_no: string
      status: 'pending' | 'observed' | 'approved' | 'rejected'
      note: string | null
      created_at: number
      decided_at: number | null
      decision_note: string | null
      decision_reasons: string | null
      commit_sha: string | null
    }>()

  if (!submission) throw new ApiError(404, 'not_found', '没有这个编号 / unknown case number')

  const changes = await c.env.DB.prepare(
    'SELECT file, action, result FROM changes WHERE submission_id = ? ORDER BY file',
  )
    .bind(submission.id)
    .all<{ file: string; action: string; result: string }>()

  return c.json({
    caseNo: submission.case_no,
    status: submission.status,
    note: submission.note,
    createdAt: submission.created_at,
    decidedAt: submission.decided_at,
    decisionNote: submission.decision_note,
    decisionReasons: submission.decision_reasons ? (JSON.parse(submission.decision_reasons) as string[]) : [],
    changes: changes.results,
  })
})

export default routes
