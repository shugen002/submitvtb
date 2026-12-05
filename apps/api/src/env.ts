export interface Env {
  DB: D1Database
  CACHE: KVNamespace

  GITHUB_OWNER: string
  GITHUB_REPO: string
  GITHUB_BRANCH: string

  VDB_JSON_URL: string
  SITE_NAME: string
  PUBLIC_ORIGIN: string
  TURNSTILE_SITE_KEY: string
  RATE_LIMIT_PER_HOUR: string

  /** Fine-grained PAT with contents:write on the vdb repository. */
  GITHUB_TOKEN: string
  GITHUB_OAUTH_CLIENT_ID: string
  GITHUB_OAUTH_CLIENT_SECRET: string
  TURNSTILE_SECRET: string
  /** One-time token used to create the very first admin account. */
  ADMIN_BOOTSTRAP_TOKEN?: string
  /** "1" enables GET /api/auth/dev-login for local development only. */
  DEV_LOGIN?: string
  /** "1" makes git reads/commits run against the local KV snapshot (dev only). */
  MOCK_GITHUB?: string
}

export interface Reviewer {
  github_id: number
  login: string
  role: 'reviewer' | 'admin'
}

export type AppEnv = {
  Bindings: Env
  Variables: {
    reviewer: Reviewer | null
  }
}
