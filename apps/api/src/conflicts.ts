import type { VtbFile } from '@submit-vdb/vdb'
import type { Env } from './env'

export interface AccountPair {
  platform: string
  id: string
}

export interface AccountConflict {
  platform: string
  id: string
  caseNo: string
  status: 'pending' | 'observed' | 'rejected'
  reasons: string[]
  note: string | null
  createdAt: number
}

export function extractAccounts(content: VtbFile): AccountPair[] {
  const pairs: AccountPair[] = []

  for (const [platform, value] of Object.entries(content.accounts ?? {})) {
    for (const single of [value].flat()) {
      const id =
        typeof single === 'string'
          ? single
          : String((single as { id?: unknown } | null)?.id ?? '')
      const trimmed = id.trim()
      if (trimmed) pairs.push({ platform, id: trimmed })
    }
  }

  return pairs
}

/**
 * Accounts that already appear in a submission that is still in flight or was
 * decided without being applied. The author has to add an explanation before
 * submitting a duplicate.
 */
export async function findAccountConflicts(env: Env, accounts: AccountPair[]): Promise<AccountConflict[]> {
  if (!accounts.length) return []

  const wanted = new Set(accounts.map((account) => `${account.platform}\u0000${account.id}`))

  const rows = await env.DB.prepare(
    `SELECT s.id, s.case_no, s.status, s.decision_reasons, s.decision_note, s.created_at, c.content
       FROM submissions s
       JOIN changes c ON c.submission_id = s.id
      WHERE s.status IN ('pending', 'observed', 'rejected')
        AND c.action = 'put'
        AND c.content IS NOT NULL
      ORDER BY s.created_at DESC
      LIMIT 2000`,
  ).all<{
    id: string
    case_no: string
    status: 'pending' | 'observed' | 'rejected'
    decision_reasons: string | null
    decision_note: string | null
    created_at: number
    content: string
  }>()

  const found = new Map<string, AccountConflict>()

  for (const row of rows.results) {
    let content: VtbFile
    try {
      content = JSON.parse(row.content) as VtbFile
    } catch {
      continue
    }

    for (const account of extractAccounts(content)) {
      const key = `${account.platform}\u0000${account.id}`
      if (!wanted.has(key) || found.has(key)) continue

      found.set(key, {
        platform: account.platform,
        id: account.id,
        caseNo: row.case_no,
        status: row.status,
        reasons: row.decision_reasons ? (JSON.parse(row.decision_reasons) as string[]) : [],
        note: row.decision_note,
        createdAt: row.created_at,
      })
    }
  }

  return [...found.values()]
}
