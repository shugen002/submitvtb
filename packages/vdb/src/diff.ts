import type { FileChange, VdbFiles, VtbFile } from './types'

export type DiffKind = 'added' | 'removed' | 'changed'

export interface FieldDiff {
  /** dot path inside the document, e.g. `accounts.bilibili` or `name.cn` */
  path: string
  kind: DiffKind
  before?: unknown
  after?: unknown
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b) return false
  if (a === null || b === null) return false
  if (typeof a !== 'object') return false
  return JSON.stringify(a) === JSON.stringify(b)
}

function walk(before: unknown, after: unknown, path: string, out: FieldDiff[]): void {
  if (same(before, after)) return

  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)])
    for (const key of keys) {
      const next = path ? `${path}.${key}` : key
      if (!(key in before)) {
        out.push({ path: next, kind: 'added', after: after[key] })
      } else if (!(key in after)) {
        out.push({ path: next, kind: 'removed', before: before[key] })
      } else {
        walk(before[key], after[key], next, out)
      }
    }
    return
  }

  out.push({ path: path || '(root)', kind: 'changed', before, after })
}

/** Field-level diff between two documents. Arrays are compared atomically. */
export function diffDocument(
  before: VtbFile | undefined,
  after: VtbFile | Partial<VtbFile> | undefined,
): FieldDiff[] {
  const out: FieldDiff[] = []
  walk(before ?? {}, after ?? {}, '', out)
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

export interface ChangeSummary {
  file: string
  action: FileChange['action']
  diff: FieldDiff[]
}

export function summarizeChanges(files: VdbFiles, changes: FileChange[]): ChangeSummary[] {
  return changes.map((change) => ({
    file: change.file,
    action: change.action,
    diff: change.action === 'delete' ? diffDocument(files[change.file], undefined) : diffDocument(files[change.file], change.content ?? {}),
  }))
}

/** Apply a change set on top of a dataset, returning a new dataset. */
export function applyChanges(files: VdbFiles, changes: FileChange[]): VdbFiles {
  const next: VdbFiles = { ...files }
  for (const change of changes) {
    if (change.action === 'delete') delete next[change.file]
    else if (change.content) next[change.file] = change.content
  }
  return next
}

export function countChangedFields(diff: FieldDiff[]): number {
  return diff.length
}
