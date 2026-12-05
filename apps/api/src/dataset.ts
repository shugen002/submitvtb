import {
  applyChanges,
  DEFAULT_LINK_SYNTAX,
  type FileChange,
  type LinkSyntax,
  type VdbFiles,
  type VtbFile,
} from '@submit-vdb/vdb'
import type { Env } from './env'
import { ApiError } from './util'
export interface Dataset {
  files: VdbFiles
  fetchedAt: number
}

const DATASET_KEY = 'dataset:files:v1'
export { DATASET_KEY }
const DATASET_TTL = 120

/**
 * In mock mode (no GitHub token) approved commits cannot reach git, so they are
 * recorded here and replayed on top of every refreshed snapshot. Production
 * always has a token, so this key is never read there.
 */
const OVERLAY_KEY = 'mock:overlay:v1'
export { OVERLAY_KEY }
const LINK_SYNTAX_KEY = 'config:link-syntax'

export async function getLinkSyntax(env: Env): Promise<LinkSyntax> {
  const override = await env.CACHE.get<LinkSyntax>(LINK_SYNTAX_KEY, 'json')
  return override ?? DEFAULT_LINK_SYNTAX
}

/**
 * The git repository is the source of truth; we read its published JSON
 * (gh-pages) as a cache-friendly snapshot. `fs.json` keys are filenames
 * with `.json`, we keep basenames internally.
 */
export async function loadDataset(env: Env, options: { force?: boolean } = {}): Promise<Dataset> {
  if (!options.force) {
    const cached = await env.CACHE.get<Dataset>(DATASET_KEY, 'json')
    if (cached?.files) return cached
  }

  const url = `${env.VDB_JSON_URL.replace(/\/$/, '')}/fs.json`
  let response: Response
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' } })
  } catch (error) {
    throw new ApiError(502, 'dataset_unavailable', `无法连接 vdb 数据源 / cannot reach ${url}: ${String(error)}`)
  }
  if (!response.ok) {
    throw new ApiError(502, 'dataset_unavailable', `无法读取 vdb 数据 / vdb returned ${response.status}`)
  }

  const raw = (await response.json()) as Record<string, VtbFile>
  const files: VdbFiles = {}
  for (const [key, value] of Object.entries(raw)) {
    files[key.replace(/\.json$/i, '')] = value
  }

  const published = await applyOverlay(env, files)
  const merged = await applyApprovedChanges(env, published)
  const dataset: Dataset = { files: merged, fetchedAt: Date.now() }
  await env.CACHE.put(DATASET_KEY, JSON.stringify(dataset), { expirationTtl: DATASET_TTL })
  return dataset
}

/**
 * The write target is a fork that does not publish its own JSON yet, so the
 * published snapshot lags behind what reviewers approved. Every applied change
 * is stored in D1; replaying them on top keeps the site consistent with the
 * fork's master without re-reading thousands of files from GitHub.
 *
 * Later rows win, so a file edited several times ends up with the last
 * approved content. When the fork eventually publishes (or is merged upstream),
 * the replay becomes a no-op because the contents match.
 */
async function applyApprovedChanges(env: Env, files: VdbFiles): Promise<VdbFiles> {
  let rows: { file: string; action: 'put' | 'delete'; content: string | null }[]
  try {
    const result = await env.DB.prepare(
      "SELECT file, action, content FROM changes WHERE result = 'applied' ORDER BY id",
    ).all<{ file: string; action: 'put' | 'delete'; content: string | null }>()
    rows = result.results
  } catch {
    return files
  }

  if (!rows.length) return files

  const merged: VdbFiles = { ...files }
  for (const row of rows) {
    if (row.action === 'delete') {
      delete merged[row.file]
      continue
    }
    try {
      merged[row.file] = JSON.parse(row.content ?? 'null') as VtbFile
    } catch {
      // skip malformed rows rather than breaking the whole dataset
    }
  }
  return merged
}

async function applyOverlay(env: Env, files: VdbFiles): Promise<VdbFiles> {
  if (env.MOCK_GITHUB !== '1') return files

  const overlay = await env.CACHE.get<Record<string, VtbFile | null>>(OVERLAY_KEY, 'json')
  if (!overlay) return files

  const merged: VdbFiles = { ...files }
  for (const [file, content] of Object.entries(overlay)) {
    if (content === null) delete merged[file]
    else merged[file] = content
  }
  return merged
}

/** Keep the snapshot in sync right after an approved commit, before CI republishes. */
export async function patchDatasetCache(env: Env, changes: FileChange[]): Promise<void> {
  const cached = await env.CACHE.get<Dataset>(DATASET_KEY, 'json')
  if (!cached?.files) return
  const files = applyChanges(cached.files, changes)
  await env.CACHE.put(DATASET_KEY, JSON.stringify({ files, fetchedAt: cached.fetchedAt }), {
    expirationTtl: DATASET_TTL,
  })
}

export async function invalidateDataset(env: Env): Promise<void> {
  await env.CACHE.delete(DATASET_KEY)
}
