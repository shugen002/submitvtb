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
  caseNo: string
  createdAt: number
  warnings: ValidationIssue[]
}

export type CaseStatus = 'pending' | 'observed' | 'approved' | 'rejected'

export interface SubmissionStatus {
  caseNo: string
  status: CaseStatus
  note: string | null
  createdAt: number
  decidedAt: number | null
  decisionNote: string | null
  decisionReasons: string[]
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
  caseNo: string
  note: string | null
  contact: string | null
  status: CaseStatus
  createdAt: number
  decidedAt: number | null
  decidedBy: string | null
  decisionNote: string | null
  decisionReasons: string[]
  commitSha: string | null
  ip: string | null
  extraNote: string | null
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

export interface ReasonItem {
  id: number
  label: string
}

export interface AccountConflict {
  platform: string
  id: string
  caseNo: string
  status: CaseStatus
  reasons: string[]
  note: string | null
  createdAt: number
}

export interface Reasons {
  observe: ReasonItem[]
  reject: ReasonItem[]
}

export interface AdminReason extends ReasonItem {
  kind: 'observe' | 'reject'
  sort: number
  active: boolean
}
