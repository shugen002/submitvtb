import { uuidV5 } from './uuid'
import type {
  AccountObject,
  AccountType,
  ParsedAccount,
  ParsedName,
  ParsedVdb,
  ParsedVtb,
  VtbFile,
} from './types'

function flattenAccounts(accounts: VtbFile['accounts']): ParsedAccount[] {
  const out: ParsedAccount[] = []
  for (const [platform, value] of Object.entries(accounts ?? {})) {
    for (const raw of [value].flat()) {
      const object: AccountObject = typeof raw === 'string' ? { id: raw } : (raw as AccountObject)
      out.push({
        ...object,
        id: String(object.id),
        type: (object.type as AccountType) ?? 'official',
        platform,
      })
    }
  }
  return out
}

function parseName(name: VtbFile['name']): ParsedName {
  const parsed: ParsedName = { extra: [] }
  const entries = Object.entries(name ?? {})

  for (const [lang, value] of entries) {
    for (const single of [value].flat()) {
      if (parsed[lang]) parsed.extra.push(single)
      else parsed[lang] = single
    }
  }

  const firstLang = entries[0]?.[0]
  if (!parsed.default && firstLang) parsed.default = firstLang

  return parsed
}

export function parseVtb(file: string, object: VtbFile, uuidNamespace: string): ParsedVtb {
  const parsed: ParsedVtb = {
    uuid: uuidV5(uuidNamespace, file),
    file,
    type: (object.type as string) || 'vtuber',
    bot: !!object.bot,
    accounts: flattenAccounts(object.accounts),
    name: parseName(object.name),
  }

  if (object.group) {
    parsed.group = uuidV5(uuidNamespace, object.group)
    parsed.group_name = object.group
  } else if (parsed.type === 'group') {
    parsed.group = parsed.uuid
  }

  return parsed
}

export interface ParseOptions {
  uuidNamespace: string
  linkSyntax: Record<string, string>
}

export function parseVdb(files: Record<string, VtbFile>, options: ParseOptions): ParsedVdb {
  return {
    meta: { uuidNamespace: options.uuidNamespace, linkSyntax: options.linkSyntax },
    vtbs: Object.entries(files).map(([file, object]) => parseVtb(file, object, options.uuidNamespace)),
  }
}
