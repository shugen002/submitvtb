import { DEFAULT_LINK_SYNTAX, DEFAULT_UUID_NAMESPACE } from './constants'
import { parseVdb } from './parse'
import type { LinkSyntax, ValidationIssue, VdbFiles, VtbFile } from './types'

/** Mirrors dd-center/vdb test/account.js */
export const NUMERIC_PLATFORMS = ['bilibili', 'niconico', 'weibo', '163music']

/** Mirrors dd-center/vdb test/filename.js */
const ILLEGAL_FILENAME_CHARS = ['\\', '/', ':', '*', '"', '<', '>', '|']

/** From the old editor's checkName(): languages are used as JSON keys. */
const ILLEGAL_LANG_CHARS = [' ', ',', ':', '*', '\\', '/']

export interface ValidateOptions {
  uuidNamespace?: string
  linkSyntax?: LinkSyntax
  /** Skip expensive rules when only checking a single file. */
  skip?: string[]
  /**
   * Files being created or edited right now. Entry-level rules (strict account
   * formats, "a VTuber needs an account") are only enforced for these, so the
   * 10k historical files cannot block a submission.
   */
  strictFiles?: string[]
}

export function validateFiles(files: VdbFiles, options: ValidateOptions = {}): ValidationIssue[] {
  const uuidNamespace = options.uuidNamespace ?? DEFAULT_UUID_NAMESPACE
  const linkSyntax = options.linkSyntax ?? DEFAULT_LINK_SYNTAX
  const skip = new Set(options.skip ?? [])
  const strict = new Set(options.strictFiles ?? [])
  const issues: ValidationIssue[] = []

  const add = (issue: ValidationIssue) => {
    if (!skip.has(issue.code)) issues.push(issue)
  }

  // ---- per-file structural rules -------------------------------------------
  const seenLower = new Map<string, string>()
  for (const file of Object.keys(files)) {
    const badChars = ILLEGAL_FILENAME_CHARS.filter((c) => file.includes(c))
    if (badChars.length) {
      add({
        code: 'filename',
        severity: 'error',
        file,
        message: `非法文件名, 不能包含 ${badChars.join(' ')} / illegal filename: ${file}.json`,
      })
    }
    if (file !== file.trim()) {
      add({
        code: 'filename-space',
        severity: 'error',
        file,
        message: `文件名 开头/结尾 存在空格 / leading or trailing space: ${file}.json`,
      })
    }
    const lower = file.toLowerCase()
    const previous = seenLower.get(lower)
    if (previous) {
      add({
        code: 'filename-duplicate',
        severity: 'warning',
        file,
        message: `文件名大小写重复 / filename differs only by case: ${previous}.json vs ${file}.json`,
      })
    } else {
      seenLower.set(lower, file)
    }
  }

  const parsed = parseVdb(files, { uuidNamespace, linkSyntax })
  const byUuid = new Set(parsed.vtbs.map((v) => v.uuid))

  // ---- per-vtb rules --------------------------------------------------------
  const accountSeen = new Map<string, string>()

  for (const vtb of parsed.vtbs) {
    const raw: VtbFile = files[vtb.file] ?? ({} as VtbFile)

    if (!vtb.name.default || !vtb.name[vtb.name.default]) {
      add({ code: 'name', severity: 'error', file: vtb.file, message: `name不对 / missing default name: ${vtb.file}.json` })
    }

    for (const lang of Object.keys(raw.name ?? {})) {
      if (ILLEGAL_LANG_CHARS.some((c) => lang.includes(c))) {
        add({
          code: 'name-lang',
          severity: 'error',
          file: vtb.file,
          message: `名称语言无效 / invalid name language: "${lang}"`,
        })
      }
    }

    if (vtb.group && !byUuid.has(vtb.group)) {
      add({
        code: 'group',
        severity: 'error',
        file: vtb.file,
        message: `社团不存在, no group ${vtb.group_name} / group not found (${vtb.file}.json)`,
      })
    }

    // raw id typing, mirrors test/id.js
    for (const [platform, value] of Object.entries(raw.accounts ?? {})) {
      for (const single of [value].flat()) {
        const ok =
          typeof single === 'string' ||
          (typeof single === 'object' && single !== null && typeof (single as { id?: unknown }).id === 'string')
        if (!ok) {
          add({
            code: 'id',
            severity: 'error',
            file: vtb.file,
            platform,
            message: `id is not string / id 必须是字符串: ${platform}`,
          })
        }
      }
    }

    for (const account of vtb.accounts) {
      const { platform, id } = account
      const isStrict = strict.has(vtb.file)

      if (!linkSyntax[platform]) {
        add({
          code: 'platform',
          severity: 'error',
          file: vtb.file,
          platform,
          id,
          message: `不明平台, unknown platform: ${platform}, ${id}`,
        })
      }

      if (!id) {
        add({
          code: 'account',
          severity: 'error',
          file: vtb.file,
          platform,
          message: `id为空 / empty account id: ${platform}`,
        })
      }

      if (NUMERIC_PLATFORMS.includes(platform) && (id === '' || Number.isNaN(Number(id)))) {
        add({
          code: 'account-number',
          severity: 'error',
          file: vtb.file,
          platform,
          id,
          message: `${platform} id: NaN, ${id}`,
        })
      }

      // Bilibili UIDs are numeric; anything else is a paste error.
      if (platform === 'bilibili' && id && !/^\d+$/.test(id)) {
        add({
          code: 'bilibili-uid',
          severity: isStrict ? 'error' : 'warning',
          file: vtb.file,
          platform,
          id,
          message: `Bilibili UID 必须是纯数字 / bilibili uid must be digits: ${id}`,
        })
      }

      if (!id) continue
      const key = `${platform}\u0000${id}`
      const owner = accountSeen.get(key)
      if (owner) {
        add({
          code: 'repeat',
          severity: 'error',
          file: vtb.file,
          platform,
          id,
          message: `重复提交的账户, duplicated: ${platform}, ${id}（已被 ${owner}.json 使用）`,
        })
      } else {
        accountSeen.set(key, vtb.file)
      }
    }

    // A VTuber without any account is not useful; groups may have none.
    if (vtb.type === 'vtuber' && strict.has(vtb.file) && vtb.accounts.length === 0) {
      add({
        code: 'account-required',
        severity: 'error',
        file: vtb.file,
        message: '虚拟主播至少需要一个账号 / a VTuber needs at least one account',
      })
    }
  }

  return issues
}

export function errorsOnly(issues: ValidationIssue[]): ValidationIssue[] {
  return issues.filter((i) => i.severity === 'error')
}
