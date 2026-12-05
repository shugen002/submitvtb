import { afterEach, describe, expect, it, vi } from 'vitest'
import { authorizeUser } from '../src/authorize'
import type { Env } from '../src/env'

const env = {
  AUTH_ORG: 'dd-center',
  GITHUB_OWNER: 'dd-center',
  GITHUB_REPO: 'vdb',
} as Env

const user = { id: 1, login: 'someone' }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('authorizeUser', () => {
  it('accepts an org member and treats them as reviewer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({ data: { organization: { viewerIsAMember: true }, repository: { viewerPermission: 'READ' } } }),
      ),
    )

    const decision = await authorizeUser(env, user, 'token')
    expect(decision).toMatchObject({ allowed: true, role: 'reviewer', orgMember: true, source: 'org+repo' })
  })

  it('accepts a repository collaborator as reviewer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({ data: { organization: { viewerIsAMember: false }, repository: { viewerPermission: 'WRITE' } } }),
      ),
    )

    const decision = await authorizeUser(env, user, 'token')
    expect(decision).toMatchObject({ allowed: true, role: 'reviewer', source: 'repo' })
  })

  it('maps repo admin to admin', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({ data: { organization: { viewerIsAMember: false }, repository: { viewerPermission: 'ADMIN' } } }),
      ),
    )

    const decision = await authorizeUser(env, user, 'token')
    expect(decision).toMatchObject({ allowed: true, role: 'admin' })
  })

  it('denies someone with neither membership nor collaborator access', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({ data: { organization: { viewerIsAMember: false }, repository: { viewerPermission: null } } }),
      ),
    )

    const decision = await authorizeUser(env, user, 'token')
    expect(decision.allowed).toBe(false)
    expect(decision.role).toBeNull()
    expect(decision.source).toBe('none')
  })

  it('falls back to REST when GraphQL is rejected', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input)
        calls.push(url)
        if (url.endsWith('/graphql')) return json({ message: 'forbidden' }, 403)
        if (url.includes('/user/memberships/orgs/')) return json({ state: 'active' })
        if (url.endsWith('/repos/dd-center/vdb')) return json({ permissions: { push: true, pull: true } })
        return json({}, 404)
      }),
    )

    const decision = await authorizeUser(env, user, 'token')
    expect(decision).toMatchObject({ allowed: true, role: 'reviewer', orgMember: true })
    expect(calls.some((url) => url.endsWith('/graphql'))).toBe(true)
    expect(calls.some((url) => url.includes('/user/memberships/orgs/'))).toBe(true)
  })

  it('maps REST permissions to roles', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input)
        if (url.endsWith('/graphql')) return json({ message: 'boom' }, 500)
        if (url.includes('/user/memberships/orgs/')) return json({ message: 'not found' }, 404)
        if (url.endsWith('/repos/dd-center/vdb')) return json({ permissions: { admin: true, push: true } })
        return json({}, 404)
      }),
    )

    const decision = await authorizeUser(env, user, 'token')
    expect(decision).toMatchObject({ allowed: true, role: 'admin', source: 'repo' })
  })
})
