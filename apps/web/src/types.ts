import type { FieldDiff, ValidationIssue, VtbFile } from '@submit-vdb/vdb'

export type { FieldDiff, ValidationIssue, VtbFile }

export interface Meta {
  siteName: string
  turnstileSiteKey: string
  platforms: string[]
  linkSyntax: Record<string, string>
  repo: string
  branch: string
  stats: { entries: number; snapshotAt: number }
}

export interface VtbSummary {
  file: string
  name: string
  names: Record<string, string | string[]>
  type: string
  bot: boolean
  group: string | null
  accounts: number
}

export interface VtbList {
  total: number
  page: number
  pageSize: number
  items: VtbSummary[]
  snapshotAt: number
}

export interface VtbDetail {
  file: string
  sha: string
  content: VtbFile
}

export interface SubmissionResult {
  id: string
  code: string
  createdAt: number
  warnings: ValidationIssue[]
}

export interface SubmissionStatus {
  status: 'pending' | 'approved' | 'rejected'
  note: string | null
  createdAt: number
  decidedAt: number | null
  decisionNote: string | null
  commitSha: string | null
  changes: { file: string; action: string; result: string }[]
}

export interface Reviewer {
  github_id: number
  login: string
  role: 'reviewer' | 'admin'
}

export interface Me {
  reviewer: Reviewer | null
  policy: { org: string; repo: string }
}

export interface ReviewItem {
  id: string
  codeHint: string
  note: string | null
  contact: string | null
  status: 'pending' | 'approved' | 'rejected'
  createdAt: number
  decidedAt: number | null
  decidedBy: string | null
  decisionNote: string | null
  commitSha: string | null
  changeCount: number
}

export interface ReviewChange {
  file: string
  action: 'put' | 'delete'
  content: VtbFile | null
  result: 'pending' | 'applied' | 'skipped' | 'conflict'
  existed: boolean
  baseBlobSha: string | null
  currentSha: string | null
  conflict: boolean
  diff: FieldDiff[]
}

export interface ReviewDetail {
  submission: ReviewItem
  changes: ReviewChange[]
  issues: ValidationIssue[]
  canApprove: boolean
}

export interface Draft {
  file: string
  content: VtbFile
  baseBlobSha?: string
  original?: VtbFile
  updatedAt: number
  deleting?: boolean
}
