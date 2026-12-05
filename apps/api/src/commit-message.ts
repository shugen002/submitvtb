import type { VtbFile } from '@submit-vdb/vdb'

export interface CommitContext {
  file: string
  action: 'put' | 'delete'
  existed: boolean
  /** file content before the change, used to name deletions */
  before?: VtbFile
  after?: VtbFile
}

export function pickName(content: VtbFile | undefined): string | undefined {
  for (const value of Object.values(content?.name ?? {})) {
    const first = [value].flat()[0]
    if (typeof first === 'string' && first.trim()) return first.trim()
  }
  return undefined
}

export function pickUid(content: VtbFile | undefined): string | undefined {
  const bilibili = [content?.accounts?.bilibili ?? []].flat()[0]
  if (!bilibili) return undefined
  const id = typeof bilibili === 'string' ? bilibili : (bilibili as { id?: unknown }).id
  const text = String(id ?? '').trim()
  return text || undefined
}

/**
 * Commit title reads like "新增 名字 (uid: 123456)" so the repository history is
 * understandable without opening the case.
 */
export function buildCommitMessage(
  reviewer: string,
  caseNo: string,
  entries: CommitContext[],
  note?: string,
): string {
  const first = entries[0]
  const title = (() => {
    if (!first) return `应用 ${caseNo}`
    if (entries.length > 1) return `批量更新 ${entries.length} 个条目（${caseNo}）`

    const content = first.action === 'delete' ? first.before : first.after
    const name = pickName(content) ?? first.file
    const uid = pickUid(content)
    const verb = first.action === 'delete' ? '移除' : first.existed ? '修改' : '新增'
    return `${verb} ${name}${uid ? ` (uid: ${uid})` : ''}`
  })()

  const files = entries.map((entry) => `${entry.file}.json (${entry.action})`).join(', ')

  return [
    title,
    '',
    `case: ${caseNo}`,
    `files: ${files}`,
    note ? `note: ${note}` : null,
    `reviewer: @${reviewer}`,
    'via: submit-vdb review console',
  ]
    .filter((line) => line !== null)
    .join('\n')
}
