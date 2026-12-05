import type { Env } from './env'
import type { GitHubUser } from './github'

export type Role = 'reviewer' | 'admin'

type RepoPermission = 'ADMIN' | 'MAINTAIN' | 'WRITE' | 'TRIAGE' | 'READ' | null

export interface AuthDecision {
  allowed: boolean
  role: Role | null
  /** how the decision was reached, for the login page and logs */
  source: 'org' | 'repo' | 'org+repo' | 'none'
  orgMember: boolean
  permission: RepoPermission
  reason?: string
}

const GRAPHQL = 'https://api.github.com/graphql'

const QUERY = `query ($org: String!, $owner: String!, $name: String!) {
  organization(login: $org) {
    viewerIsAMember
  }
  repository(owner: $owner, name: $name) {
    viewerPermission
  }
}`

function decide(orgMember: boolean, permission: RepoPermission, reason?: string): AuthDecision {
  const collaborator = permission !== null
  const allowed = orgMember || collaborator
  const isAdmin = permission === 'ADMIN' || permission === 'MAINTAIN'

  return {
    allowed,
    role: allowed ? (isAdmin ? 'admin' : 'reviewer') : null,
    source: orgMember && collaborator ? 'org+repo' : orgMember ? 'org' : collaborator ? 'repo' : 'none',
    orgMember,
    permission,
    reason: allowed ? undefined : (reason ?? '既不是组织成员，也不是仓库协作者'),
  }
}

/**
 * Ask GitHub who this user is, using the user's own OAuth token.
 *
 * One GraphQL call answers both questions:
 *   - organization(login).viewerIsAMember  → dd-center membership
 *   - repository(owner,name).viewerPermission → vdb collaborator level
 *
 * The bot token is not involved, so it needs no org or administration scopes.
 */
export async function authorizeUser(env: Env, user: GitHubUser, token: string): Promise<AuthDecision> {
  try {
    const response = await fetch(GRAPHQL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'submit-vdb-worker',
      },
      body: JSON.stringify({
        query: QUERY,
        variables: { org: env.AUTH_ORG, owner: env.GITHUB_OWNER, name: env.GITHUB_REPO },
      }),
    })

    if (response.ok) {
      const payload = (await response.json()) as {
        data?: {
          organization?: { viewerIsAMember?: boolean } | null
          repository?: { viewerPermission?: string } | null
        }
      }
      const orgMember = payload.data?.organization?.viewerIsAMember === true
      const raw = payload.data?.repository?.viewerPermission ?? null
      return decide(orgMember, raw as RepoPermission)
    }
  } catch {
    // fall through to REST
  }

  return restFallback(env, user, token)
}

async function restFallback(env: Env, user: GitHubUser, token: string): Promise<AuthDecision> {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'submit-vdb-worker',
  }

  let orgMember = false
  let permission: RepoPermission = null

  try {
    const response = await fetch(
      `https://api.github.com/user/memberships/orgs/${encodeURIComponent(env.AUTH_ORG)}`,
      { headers },
    )
    if (response.ok) {
      const membership = (await response.json()) as { state?: string }
      orgMember = membership.state === 'active'
    }
  } catch {
    // ignore
  }

  try {
    const response = await fetch(
      `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}`,
      { headers },
    )
    if (response.ok) {
      const repo = (await response.json()) as {
        permissions?: { admin?: boolean; maintain?: boolean; push?: boolean; triage?: boolean; pull?: boolean }
      }
      permission = fromPermissions(repo.permissions)
    }
  } catch {
    // ignore
  }

  return decide(orgMember, permission, `无法确认 ${user.login} 的权限`)
}

function fromPermissions(
  permissions: { admin?: boolean; maintain?: boolean; push?: boolean; triage?: boolean; pull?: boolean } | undefined,
): RepoPermission {
  if (!permissions) return null
  if (permissions.admin) return 'ADMIN'
  if (permissions.maintain) return 'MAINTAIN'
  if (permissions.push) return 'WRITE'
  if (permissions.triage) return 'TRIAGE'
  if (permissions.pull) return 'READ'
  return null
}
