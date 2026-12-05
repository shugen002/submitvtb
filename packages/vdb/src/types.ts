/**
 * Shapes of the VDB data, kept structurally compatible with dd-center/vdb.
 *
 * A vtbs/*.json file is a plain JSON object:
 *   {
 *     "name": { "cn": "…", "jp": "…", "en": ["…", "…"] },
 *     "accounts": { "bilibili": "123", "twitter": ["a", { "id": "b", "type": "relay" }] },
 *     "type": "vtuber" | "group" | "fan" | "unknow",
 *     "bot": true,
 *     "group": "社团文件名（不带 .json）",
 *     ...extra fields are preserved verbatim
 *   }
 */

export type AccountType = 'official' | 'relay'

export interface AccountObject {
  id: string
  type?: AccountType
  [key: string]: unknown
}

export type AccountValue = string | AccountObject

export type NameValue = string | string[]

export interface VtbFile {
  name: Record<string, NameValue>
  accounts?: Record<string, AccountValue | AccountValue[]>
  type?: string
  bot?: boolean
  group?: string
  [key: string]: unknown
}

/** filename (without `.json`) -> raw file object */
export type VdbFiles = Record<string, VtbFile>

/** platform -> URL template containing `{id}` */
export interface LinkSyntax {
  [platform: string]: string
}

export interface ParsedAccount {
  platform: string
  id: string
  type: AccountType
  [key: string]: unknown
}

export interface ParsedName {
  default?: string
  extra: string[]
  [lang: string]: string | string[] | undefined
}

export interface ParsedVtb {
  uuid: string
  file: string
  type: string
  bot: boolean
  accounts: ParsedAccount[]
  name: ParsedName
  group?: string
  group_name?: string
}

export interface ParsedVdb {
  meta: { uuidNamespace: string; linkSyntax: LinkSyntax }
  vtbs: ParsedVtb[]
}

export type ChangeAction = 'put' | 'delete'

export interface FileChange {
  /** filename without `.json` */
  file: string
  action: ChangeAction
  /** full replacement document, required for `put` */
  content?: VtbFile
  /** blob sha the submitter saw when editing (optimistic lock) */
  baseBlobSha?: string
}

export type IssueSeverity = 'error' | 'warning'

export interface ValidationIssue {
  code: string
  message: string
  severity: IssueSeverity
  file?: string
  platform?: string
  id?: string
}
