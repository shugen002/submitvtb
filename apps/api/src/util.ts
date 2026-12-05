export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
  }
}

const encoder = new TextEncoder()

export function sha256Hex(input: string): Promise<string> {
  return crypto.subtle.digest('SHA-256', encoder.encode(input)).then((digest) =>
    Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(''),
  )
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function randomCode(length = 8): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  let out = ''
  for (const byte of bytes) out += CODE_ALPHABET[byte % CODE_ALPHABET.length]
  return out
}

/** `ABCD-EFGH` for display; lookup always normalises first. */
export function formatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4, 8)}`
}

export function normalizeCode(code: string): string {
  return String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function randomId(bytes = 12): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('')
}

const CASE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** Human-readable case number, e.g. `C-261206-4F2A` (Asia/Shanghai date). */
export function caseNumber(at: Date = new Date()): string {
  const shifted = new Date(at.getTime() + 8 * 3600 * 1000)
  const yy = String(shifted.getUTCFullYear()).slice(2)
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(shifted.getUTCDate()).padStart(2, '0')

  const bytes = crypto.getRandomValues(new Uint8Array(4))
  let suffix = ''
  for (const byte of bytes) suffix += CASE_ALPHABET[byte % CASE_ALPHABET.length]

  return `C-${yy}${mm}${dd}-${suffix}`
}

export function clientIp(request: Request): string {
  return request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for') ?? 'unknown'
}

export function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim())
  }
  return null
}

export function serializeCookie(
  name: string,
  value: string,
  options: { maxAge?: number; path?: string; httpOnly?: boolean; secure?: boolean; sameSite?: string } = {},
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`]
  parts.push(`Path=${options.path ?? '/'}`)
  if (options.maxAge !== undefined) parts.push(`Max-Age=${options.maxAge}`)
  if (options.httpOnly !== false) parts.push('HttpOnly')
  if (options.secure !== false) parts.push('Secure')
  parts.push(`SameSite=${options.sameSite ?? 'Lax'}`)
  return parts.join('; ')
}

export async function readJson<T>(request: Request, limit = 512 * 1024): Promise<T> {
  const text = await request.text()
  if (text.length > limit) throw new ApiError(413, 'payload_too_large', '请求体过大 / payload too large')
  try {
    return JSON.parse(text) as T
  } catch {
    throw new ApiError(400, 'invalid_json', '请求体不是合法 JSON / invalid JSON body')
  }
}

export function assertString(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') throw new ApiError(400, 'invalid_field', `${field} 必须是字符串 / must be a string`)
  if (value.length > maxLength) throw new ApiError(400, 'invalid_field', `${field} 超长 / too long (max ${maxLength})`)
  return value
}

export function assertOptionalString(value: unknown, field: string, maxLength: number): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  return assertString(value, field, maxLength)
}
