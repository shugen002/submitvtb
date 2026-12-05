import { describe, expect, it, vi, afterEach } from 'vitest'
import { commitFiles } from '../src/github'
import { loadDataset } from '../src/dataset'
import { formatCode, normalizeCode, sha256Hex } from '../src/util'
import type { Env } from '../src/env'

function memoryKv(): KVNamespace {  const map = new Map<string, string>()
  return {
    get: async (key: string, type?: string) => {
      const value = map.get(key)
      if (value === undefined) return null
      return type === 'json' ? (JSON.parse(value) as unknown) : value
    },
    put: async (key: string, value: string) => {
      map.set(key, value)
    },
    delete: async (key: string) => {
      map.delete(key)
    },
  } as unknown as KVNamespace
}

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    CACHE: memoryKv(),
    GITHUB_OWNER: 'dd-center',
    GITHUB_REPO: 'vdb',
    GITHUB_BRANCH: 'master',
    VDB_JSON_URL: 'https://example.invalid/json',
    SITE_NAME: 'test',
    PUBLIC_ORIGIN: 'http://localhost:5173',
    TURNSTILE_SITE_KEY: 'key',
    RATE_LIMIT_PER_HOUR: '30',
    AUTH_ORG: 'dd-center',
    GITHUB_TOKEN: '',
    GITHUB_OAUTH_CLIENT_ID: '',
    GITHUB_OAUTH_CLIENT_SECRET: '',
    TURNSTILE_SECRET: '',
    MOCK_GITHUB: '0',
    ...overrides,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('codes', () => {
  it('formats and normalises lookup codes', () => {
    expect(formatCode('ABCDEFGH')).toBe('ABCD-EFGH')
    expect(normalizeCode('abcd efgh')).toBe('ABCDEFGH')
    expect(normalizeCode('ABCD-EFGH')).toBe('ABCDEFGH')
  })

  it('hashes with sha-256', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})

describe('loadDataset', () => {
  it('replays applied changes from D1 on top of the published snapshot', async () => {
    const env = makeEnv()
    env.DB = {
      prepare: () => ({
        all: async () => ({
          results: [
            { file: '覆盖', action: 'put', content: JSON.stringify({ name: { cn: '第一版' } }) },
            { file: '覆盖', action: 'put', content: JSON.stringify({ name: { cn: '第二版' } }) },
            { file: '删除', action: 'delete', content: null },
          ],
        }),
      }),
    } as unknown as D1Database

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              '覆盖.json': { name: { cn: '旧' } },
              '删除.json': { name: { cn: '删除' } },
              '保留.json': { name: { cn: '保留' } },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    )

    const dataset = await loadDataset(env)
    expect(dataset.files['覆盖']).toEqual({ name: { cn: '第二版' } })
    expect(dataset.files['删除']).toBeUndefined()
    expect(dataset.files['保留']).toEqual({ name: { cn: '保留' } })
  })

  it('replays the mock overlay on top of a refreshed snapshot', async () => {
    const env = makeEnv({ MOCK_GITHUB: '1' })
    await env.CACHE.put(
      'mock:overlay:v1',
      JSON.stringify({ 覆盖: { name: { cn: '覆盖' } }, 删除: null }),
    )

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              '删除.json': { name: { cn: '删除' } },
              '保留.json': { name: { cn: '保留' } },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    )

    const dataset = await loadDataset(env)
    expect(dataset.files['覆盖']).toEqual({ name: { cn: '覆盖' } })
    expect(dataset.files['删除']).toBeUndefined()
    expect(dataset.files['保留']).toEqual({ name: { cn: '保留' } })
  })
})

describe('commitFiles', () => {
  it('patches the cached dataset in mock mode', async () => {
    const env = makeEnv({ MOCK_GITHUB: '1' })
    await env.CACHE.put('dataset:files:v1', JSON.stringify({ files: {}, fetchedAt: 0 }))

    const result = await commitFiles(env, [{ path: 'vtbs/新条目.json', content: '{"name":{"cn":"新条目"}}' }], 'test')

    expect('commit' in result && result.commit.startsWith('mock')).toBe(true)

    const cached = await env.CACHE.get<{ files: Record<string, unknown> }>('dataset:files:v1', 'json')
    expect(cached?.files['新条目']).toEqual({ name: { cn: '新条目' } })
  })

  it('retries against a moved master and reports the attempt count', async () => {
    const env = makeEnv({ GITHUB_TOKEN: 'token' })
    let refUpdates = 0
    let treePayload: { base_tree?: string; tree?: { path: string; mode?: string; type?: string; sha?: string | null }[] } | undefined

    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

      if (url.endsWith('/git/ref/heads/master') && method === 'GET') return json({ object: { sha: 'c1' } })
      if (url.endsWith('/git/commits/c1')) return json({ tree: { sha: 't1' } })
      if (url.endsWith('/git/blobs')) return json({ sha: 'blob1' })
      if (url.endsWith('/git/trees')) {
        treePayload = JSON.parse(String(init?.body)) as typeof treePayload
        return json({ sha: 'tree2' })
      }
      if (url.endsWith('/git/commits') && method === 'POST') return json({ sha: 'c2' })
      if (url.endsWith('/git/refs/heads/master') && method === 'PATCH') {
        refUpdates += 1
        return refUpdates < 3 ? json({ message: 'not a fast forward' }, 422) : json({})
      }
      return json({ message: `unexpected ${method} ${url}` }, 500)
    })

    vi.stubGlobal('fetch', fetchMock)

    const result = await commitFiles(env, [{ path: 'vtbs/a.json', content: '{}' }], 'msg')
    expect('commit' in result).toBe(true)
    expect('attempts' in result && result.attempts).toBe(3)
    expect(refUpdates).toBe(3)

    // GitHub rejects tree entries without a valid mode/type
    // ("Must supply a valid tree.mode").
    expect(treePayload?.tree?.[0]).toMatchObject({ path: 'vtbs/a.json', mode: '100644', type: 'blob', sha: 'blob1' })
  })
})
