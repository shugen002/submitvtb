const ILLEGAL_CHARS = ['\\', '/', ':', '*', '"', '<', '>', '|']
const MAX_LENGTH = 120

export type FilenameResult = { ok: true; file: string } | { ok: false; error: string }

/**
 * Normalise a user-supplied filename to a vdb `vtbs/<file>.json` basename.
 * Mirrors the client-side checks in the old editor, plus the on-disk rules
 * from dd-center/vdb test/filename.js and test/filename-space.js.
 */
export function normalizeFilename(raw: string): FilenameResult {
  const input = String(raw ?? '')
  if (!input.length) return { ok: false, error: '文件名不能为空 / filename is empty' }
  if (input !== input.trim()) return { ok: false, error: '文件名 开头/结尾 存在空格 / leading or trailing space' }

  const file = input.replace(/\.json$/i, '')

  if (!file.length) return { ok: false, error: '文件名不能为空 / filename is empty' }
  if (file.length > MAX_LENGTH) return { ok: false, error: `文件名过长（上限 ${MAX_LENGTH}）/ filename too long` }
  if (file === '.' || file === '..') return { ok: false, error: '非法文件名 / illegal filename' }

  const bad = ILLEGAL_CHARS.filter((c) => file.includes(c))
  if (bad.length) {
    return { ok: false, error: `非法文件名, 不能包含 ${bad.join(' ')} / illegal filename` }
  }
  if (/\p{Cc}/u.test(file)) return { ok: false, error: '文件名包含控制字符 / control character' }

  return { ok: true, file }
}

export function vtbPath(file: string): string {
  return `vtbs/${file}.json`
}
