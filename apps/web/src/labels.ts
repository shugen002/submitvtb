import type { FieldDiff } from './types'

export const TYPE_LABELS: Record<string, string> = {
  vtuber: '虚拟主播',
  group: '社团',
  fan: '粉丝 / 二创',
  unknow: '未知',
}

export function typeLabel(value: unknown): string {
  const key = String(value ?? '')
  return TYPE_LABELS[key] ?? key ?? '未知'
}

export const PLATFORM_LABELS: Record<string, string> = {
  youtube: 'YouTube',
  youtubeAt: 'YouTube @用户名',
  bilibili: 'Bilibili',
  twitter: 'Twitter',
  userlocal: 'UserLocal',
  pixiv: 'Pixiv',
  afdian: '爱发电',
  peing: 'Peing',
  'ci-en': 'Ci-en',
  github: 'GitHub',
  instagram: 'Instagram',
  booth: 'Booth',
  marshmallow: '棉花糖',
  'amazon.co.jp': 'Amazon 愿望单',
  line: 'LINE',
  niconico: 'niconico',
  showroom: 'SHOWROOM',
  fantia: 'Fantia',
  twitch: 'Twitch',
  tiktok: 'TikTok',
  weibo: '微博',
  weiboByName: '微博（昵称）',
  web: '个人网站',
  facebook: 'Facebook',
  email: '邮箱',
  jvcmusic: 'JVC Music',
  telegram: 'Telegram',
  patreon: 'Patreon',
  teespring: 'Teespring',
  popiask: 'Popiask',
  '163music': '网易云音乐',
  other: '其他',
  acfun: 'AcFun',
  pomeet: 'Pomeet',
}

export function platformLabel(key: string): string {
  return PLATFORM_LABELS[key] ?? key
}

export const LANG_LABELS: Record<string, string> = {
  cn: '中文',
  jp: '日文',
  en: '英文',
  kr: '韩文',
}

export function langLabel(lang: string): string {
  return LANG_LABELS[lang] ?? lang
}

/** Turn a diff path such as `accounts.bilibili` into something readable. */
export function fieldLabel(path: string): string {
  const [head, second] = path.split('.')
  if (head === 'name' && second) return `名字 · ${langLabel(second)}`
  if (head === 'accounts' && second) return platformLabel(second)
  if (path === 'type') return '类型'
  if (path === 'bot') return '机器人'
  if (path === 'group') return '所属社团'
  if (path === 'name') return '名字'
  if (path === 'accounts') return '账号'
  return path
}

function formatAccount(value: unknown): string {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && 'id' in value) {
    const account = value as { id: unknown; type?: unknown }
    const id = String(account.id)
    return account.type && account.type !== 'official' ? `${id}（${String(account.type)}）` : id
  }
  return JSON.stringify(value)
}

export function formatValue(path: string, value: unknown): string {
  if (value === undefined || value === null) return '—'

  if (path === 'type') return typeLabel(value)
  if (path === 'bot') return value ? '是' : '否'

  if (Array.isArray(value)) {
    if (!value.length) return '—'
    return value.map((item) => formatAccount(item)).join('、')
  }

  if (typeof value === 'object') return JSON.stringify(value)
  if (typeof value === 'boolean') return value ? '是' : '否'
  return String(value)
}

export interface DiffRow {
  path: string
  label: string
  kind: FieldDiff['kind']
  before: string
  after: string
}

export function toRows(diff: FieldDiff[]): DiffRow[] {
  const rows: DiffRow[] = []

  for (const item of diff) {
    const value = item.kind === 'removed' ? item.before : item.after

    // A brand new file shows `name` / `accounts` as a whole object; expand it
    // into one row per language / platform so the table reads naturally.
    if (
      (item.path === 'name' || item.path === 'accounts') &&
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        const path = `${item.path}.${key}`
        rows.push({
          path,
          label: fieldLabel(path),
          kind: item.kind,
          before: item.kind === 'added' ? '—' : formatValue(path, entry),
          after: item.kind === 'removed' ? '—' : formatValue(path, entry),
        })
      }
      continue
    }

    rows.push({
      path: item.path,
      label: fieldLabel(item.path),
      kind: item.kind,
      before: formatValue(item.path, item.before),
      after: formatValue(item.path, item.after),
    })
  }

  return rows
}

/** Errors from the API append the technical part after a full-width colon. */
export function splitTechnical(message: string): { text: string; detail?: string } {
  const index = message.indexOf('：')
  if (index === -1) return { text: message }
  return { text: message.slice(0, index), detail: message.slice(index + 1) }
}
