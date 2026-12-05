import type { Env } from './env'
import { DATASET_KEY, loadDataset, OVERLAY_KEY, type Dataset } from './dataset'

const API = 'https://api.github.com'

/**
 * Without a token the Worker cannot talk to GitHub. The mock is opt-in
 * (`MOCK_GITHUB=1`, set in .dev.vars only) so a production deployment that is
 * missing its token fails loudly instead of pretending to commit.
 */
export function isMockMode(env: Env): boolean {
  return env.MOCK_GITHUB === '1'
}

/**
 * Secrets arrive by copy-paste, so accept the shapes people actually paste:
 * line wraps, stray spaces, BOM/zero-width characters, quotes, or a leading
 * "Bearer ". Tokens never contain whitespace, so it is safe to drop it all.
 */
export function normalizeToken(raw: string | undefined): string {
  return (raw ?? '')
    .replace(/[\uFEFF\u200B\s]/g, '')
    .replace(/^["']+|["']+$/g, '')
    .replace(/^bearer/i, '')
    .replace(/^token/i, '')
}

export function tokenShape(token: string): 'fine-grained' | 'classic' | 'unknown' | 'empty' {
  if (!token) return 'empty'
  if (token.startsWith('github_pat_')) return 'fine-grained'
  if (/^gh[pousr]_/.test(token)) return 'classic'
  return 'unknown'
}

function weakSha(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `mock${hash.toString(16).padStart(8, '0')}`
}

export class GitHubError extends Error {
  constructor(
    readonly status: number,
    readonly endpoint: string,
    readonly body: string,
  ) {
    super(`GitHub ${status} on ${endpoint}: ${body.slice(0, 300)}`)
  }
}

export interface RepoHead {
  commit: string
  tree: string
}

export interface RepoFile {
  sha: string
  text: string
}

export interface TreeEntry {
  path: string
  mode: '100644'
  type: 'blob'
  sha: string | null
}

function decodeBase64Utf8(value: string): string {
  const binary = atob(value.replace(/\s/g, ''))
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

export class GitHubClient {
  constructor(private readonly env: Env) {}

  /** Secrets pasted through a shell pipe often carry a trailing newline. */
  private get token(): string {
    return normalizeToken(this.env.GITHUB_TOKEN)
  }

  private get repoPath(): string {
    return `/repos/${this.env.GITHUB_OWNER}/${this.env.GITHUB_REPO}`
  }

  private async request<T>(endpoint: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(`${API}${this.repoPath}${endpoint}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.token}`,
        'User-Agent': 'submit-vdb-worker',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.headers ?? {}),
      },
    })
    const text = await response.text()
    if (!response.ok) throw new GitHubError(response.status, endpoint, text)
    return (text ? JSON.parse(text) : undefined) as T
  }

  async head(): Promise<RepoHead> {
    if (isMockMode(this.env)) return { commit: 'mock-commit', tree: 'mock-tree' }

    const ref = await this.request<{ object: { sha: string } }>(`/git/ref/heads/${this.env.GITHUB_BRANCH}`)
    const commit = await this.request<{ tree: { sha: string } }>(`/git/commits/${ref.object.sha}`)
    return { commit: ref.object.sha, tree: commit.tree.sha }
  }

  /** Returns null when the path does not exist on the branch. */
  async file(path: string): Promise<RepoFile | null> {
    if (isMockMode(this.env)) {
      const file = path.replace(/^vtbs\//, '').replace(/\.json$/, '')
      const { files } = await loadDataset(this.env)
      const content = files[file]
      if (!content) return null
      const text = `${JSON.stringify(content, null, 2)}\n`
      return { sha: weakSha(text), text }
    }

    // Encode each segment: encodeURIComponent would turn "vtbs/x.json" into
    // "vtbs%2Fx.json", which the contents API does not resolve.
    const encodedPath = path.split('/').map(encodeURIComponent).join('/')

    try {
      const data = await this.request<{ sha: string; content: string; encoding: string }>(
        `/contents/${encodedPath}?ref=${encodeURIComponent(this.env.GITHUB_BRANCH)}`,
      )
      return { sha: data.sha, text: decodeBase64Utf8(data.content) }
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return null
      throw error
    }
  }

  async createBlob(content: string): Promise<string> {
    const data = await this.request<{ sha: string }>('/git/blobs', {
      method: 'POST',
      body: JSON.stringify({ content, encoding: 'utf-8' }),
    })
    return data.sha
  }

  async createTree(baseTree: string, entries: TreeEntry[]): Promise<string> {
    const data = await this.request<{ sha: string }>('/git/trees', {
      method: 'POST',
      body: JSON.stringify({ base_tree: baseTree, tree: entries }),
    })
    return data.sha
  }

  async createCommit(message: string, tree: string, parents: string[]): Promise<string> {
    const data = await this.request<{ sha: string }>('/git/commits', {
      method: 'POST',
      body: JSON.stringify({ message, tree, parents }),
    })
    return data.sha
  }

  async updateRef(commit: string): Promise<void> {
    await this.request(`/git/refs/heads/${this.env.GITHUB_BRANCH}`, {
      method: 'PATCH',
      body: JSON.stringify({ sha: commit, force: false }),
    })
  }
}

export interface PendingFile {
  path: string
  /** null deletes the file */
  content: string | null
}

/**
 * Write a set of files as one atomic commit.
 *
 * GitHub's ref update is compare-and-swap: if master moved while we were
 * building the tree, the PATCH fails and we retry against the new head.
 * Each retry re-uploads blobs, which is cheap for a handful of files.
 */
export async function commitFiles(
  env: Env,
  files: PendingFile[],
  message: string,
): Promise<{ commit: string; attempts: number } | { skipped: true }> {
  if (!files.length) return { skipped: true }
  if (isMockMode(env)) return mockCommit(env, files)

  const client = new GitHubClient(env)
  const maxAttempts = 5

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const head = await client.head()

    const blobs = await Promise.all(
      files
        .filter((file) => file.content !== null)
        .map(async (file) => ({
          path: file.path,
          mode: '100644' as const,
          type: 'blob' as const,
          sha: await client.createBlob(file.content as string),
        })),
    )

    const entries: TreeEntry[] = [
      ...blobs,
      ...files
        .filter((file) => file.content === null)
        .map((file) => ({ path: file.path, mode: '100644' as const, type: 'blob' as const, sha: null })),
    ]

    const tree = await client.createTree(head.tree, entries)
    const commit = await client.createCommit(message, tree, [head.commit])

    try {
      await client.updateRef(commit)
      return { commit, attempts: attempt }
    } catch (error) {
      const conflict = error instanceof GitHubError && (error.status === 409 || error.status === 422)
      if (!conflict || attempt === maxAttempts) throw error
      // master moved; rebuild on the new head
    }
  }

  throw new GitHubError(409, 'update-ref', 'branch kept moving, giving up')
}

async function mockCommit(env: Env, files: PendingFile[]): Promise<{ commit: string; attempts: number }> {
  const dataset = await loadDataset(env)
  const next = { ...dataset.files }
  const overlay = (await env.CACHE.get<Record<string, unknown | null>>(OVERLAY_KEY, 'json')) ?? {}

  for (const file of files) {
    const name = file.path.replace(/^vtbs\//, '').replace(/\.json$/, '')
    if (file.content === null) {
      delete next[name]
      overlay[name] = null
    } else {
      const parsed = JSON.parse(file.content) as (typeof next)[string]
      next[name] = parsed
      overlay[name] = parsed
    }
  }

  await env.CACHE.put(OVERLAY_KEY, JSON.stringify(overlay))

  const updated: Dataset = { files: next, fetchedAt: Date.now() }
  await env.CACHE.put(DATASET_KEY, JSON.stringify(updated), { expirationTtl: 120 })

  return { commit: `mock${Date.now().toString(16)}`, attempts: 1 }
}

export interface GitHubStatus {
  configured: boolean
  ok: boolean
  login?: string
  status?: number
  tokenShape?: 'fine-grained' | 'classic' | 'unknown' | 'empty'
  lastError?: { at: number; status: number; endpoint: string; message: string } | null
}

/** Cheap self-check for the health endpoint; cached so it is not called per request. */
export async function githubStatus(env: Env): Promise<GitHubStatus> {
  const token = normalizeToken(env.GITHUB_TOKEN)
  const shape = tokenShape(token)
  const lastError = await env.CACHE.get<GitHubStatus['lastError']>('diag:github:last', 'json')

  if (!token) return { configured: false, ok: false, tokenShape: shape, lastError }

  const cached = await env.CACHE.get<GitHubStatus>('diag:github', 'json')
  if (cached) return { ...cached, lastError }

  try {
    const response = await fetch(`${API}/user`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'submit-vdb-worker',
      },
    })
    const data = response.ok ? ((await response.json()) as GitHubUser) : null
    const result: GitHubStatus = {
      configured: true,
      ok: response.ok,
      login: data?.login,
      status: response.status,
      tokenShape: shape,
    }
    // Cache failures briefly so a freshly fixed token shows up quickly.
    await env.CACHE.put('diag:github', JSON.stringify(result), { expirationTtl: result.ok ? 300 : 60 })
    return { ...result, lastError }
  } catch {
    return { configured: true, ok: false, status: 0, tokenShape: shape, lastError }
  }
}

export interface GitHubUser {
  id: number
  login: string
  avatar_url?: string
}

export async function fetchGitHubUser(login: string): Promise<GitHubUser> {
  const response = await fetch(`${API}/users/${encodeURIComponent(login)}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'submit-vdb-worker' },
  })
  if (!response.ok) throw new GitHubError(response.status, `/users/${login}`, await response.text())
  return (await response.json()) as GitHubUser
}

export async function exchangeOAuthCode(env: Env, code: string, redirectUri: string): Promise<string> {
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: (env.GITHUB_OAUTH_CLIENT_ID ?? '').trim(),
      client_secret: (env.GITHUB_OAUTH_CLIENT_SECRET ?? '').trim(),
      code,
      redirect_uri: redirectUri,
    }),
  })
  const data = (await response.json()) as { access_token?: string; error?: string; error_description?: string }
  if (!data.access_token) {
    throw new GitHubError(400, 'oauth/access_token', data.error_description ?? data.error ?? 'no access_token')
  }
  return data.access_token
}

export async function fetchOAuthUser(token: string): Promise<GitHubUser> {
  const response = await fetch(`${API}/user`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'submit-vdb-worker',
    },
  })
  if (!response.ok) throw new GitHubError(response.status, '/user', await response.text())
  return (await response.json()) as GitHubUser
}
