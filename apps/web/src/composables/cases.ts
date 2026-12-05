export interface SavedCase {
  caseNo: string
  title: string
  createdAt: number
}

const KEY = 'svdb:cases'
const LIMIT = 50

export function listCases(): SavedCase[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedCase[]
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item) => item && typeof item.caseNo === 'string')
  } catch {
    return []
  }
}

export function saveCase(entry: SavedCase): void {
  try {
    const rest = listCases().filter((item) => item.caseNo !== entry.caseNo)
    localStorage.setItem(KEY, JSON.stringify([entry, ...rest].slice(0, LIMIT)))
  } catch {
    // private mode: the case number still shows on screen
  }
}

export function forgetCase(caseNo: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(listCases().filter((item) => item.caseNo !== caseNo)))
  } catch {
    // ignore
  }
}
