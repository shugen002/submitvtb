import { describe, expect, it } from 'vitest'
import {
  DEFAULT_UUID_NAMESPACE,
  diffDocument,
  parseVtb,
  sha1,
  uuidV5,
  validateFiles,
  type VdbFiles,
} from '../src/index'

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

describe('sha1 / uuid v5', () => {
  it('matches the reference SHA-1 vector', () => {
    expect(hex(sha1(new TextEncoder().encode('abc')))).toBe('a9993e364706816aba3e25717850c26c9cd0d89d')
  })

  it('matches the reference UUID v5 vector', () => {
    expect(uuidV5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'www.example.com')).toBe(
      '2ed6657d-e927-568b-95e1-2665a8aea6a2',
    )
  })

  it('is stable for a vdb filename', () => {
    const a = uuidV5(DEFAULT_UUID_NAMESPACE, '湊あくあ')
    const b = uuidV5(DEFAULT_UUID_NAMESPACE, '湊あくあ')
    expect(a).toBe(b)
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})

describe('parseVtb', () => {
  it('flattens names and accounts like dd-center/vdb', () => {
    const parsed = parseVtb(
      'A',
      {
        name: { cn: '甲', jp: ['A', 'B'] },
        accounts: { bilibili: '123', twitter: ['x', { id: 'y', type: 'relay' }] },
      },
      DEFAULT_UUID_NAMESPACE,
    )

    expect(parsed.name).toEqual({ cn: '甲', jp: 'A', extra: ['B'], default: 'cn' })
    expect(parsed.accounts).toEqual([
      { platform: 'bilibili', id: '123', type: 'official' },
      { platform: 'twitter', id: 'x', type: 'official' },
      { platform: 'twitter', id: 'y', type: 'relay' },
    ])
    expect(parsed.type).toBe('vtuber')
    expect(parsed.bot).toBe(false)
  })

  it('treats a group record as its own group', () => {
    const parsed = parseVtb('社团', { name: { cn: '社团' }, type: 'group' }, DEFAULT_UUID_NAMESPACE)
    expect(parsed.group).toBe(parsed.uuid)
  })

  it('links a member to its group by filename', () => {
    const groupUuid = uuidV5(DEFAULT_UUID_NAMESPACE, '社团')
    const parsed = parseVtb(
      '成员',
      { name: { cn: '成员' }, group: '社团' },
      DEFAULT_UUID_NAMESPACE,
    )
    expect(parsed.group).toBe(groupUuid)
    expect(parsed.group_name).toBe('社团')
  })
})

describe('validateFiles', () => {
  const ok = (): VdbFiles => ({
    '社团': { name: { cn: '社团' }, type: 'group' },
    '成员': { name: { cn: '成员' }, accounts: { bilibili: '123' }, group: '社团' },
  })

  it('accepts a clean dataset', () => {
    expect(validateFiles(ok())).toEqual([])
  })

  it('reports duplicated accounts across files', () => {
    const files = ok()
    files['别的成员'] = { name: { cn: '别的成员' }, accounts: { bilibili: '123' } }
    const issues = validateFiles(files)
    expect(issues.some((i) => i.code === 'repeat')).toBe(true)
  })

  it('reports unknown platforms', () => {
    const files = ok()
    files['成员'].accounts = { myspace: '1' }
    expect(validateFiles(files).some((i) => i.code === 'platform')).toBe(true)
  })

  it('reports non-numeric ids on numeric platforms', () => {
    const files = ok()
    files['成员'].accounts = { bilibili: 'abc' }
    expect(validateFiles(files).some((i) => i.code === 'account-number')).toBe(true)
  })

  it('reports missing groups', () => {
    const files = ok()
    files['成员'].group = '不存在的社团'
    expect(validateFiles(files).some((i) => i.code === 'group')).toBe(true)
  })

  it('reports a missing default name', () => {
    const files = ok()
    files['无名'] = { name: {} }
    expect(validateFiles(files).some((i) => i.code === 'name')).toBe(true)
  })

  it('reports illegal filename characters and surrounding spaces', () => {
    const files = ok()
    files['a/b'] = { name: { cn: 'a' } }
    files[' 空格 '] = { name: { cn: 'b' } }
    const codes = validateFiles(files).map((i) => i.code)
    expect(codes).toContain('filename')
    expect(codes).toContain('filename-space')
  })

  it('reports non-string account ids', () => {
    const files = ok()
    files['成员'].accounts = { bilibili: { id: 123 as unknown as string } }
    expect(validateFiles(files).some((i) => i.code === 'id')).toBe(true)
  })

  it('requires numeric bilibili uids for edited files', () => {
    const files = ok()
    files['成员'].accounts = { bilibili: '12.5' }

    const lenient = validateFiles(files)
    expect(lenient.find((i) => i.code === 'bilibili-uid')?.severity).toBe('warning')

    const strict = validateFiles(files, { strictFiles: ['成员'] })
    expect(strict.find((i) => i.code === 'bilibili-uid')?.severity).toBe('error')
  })

  it('requires at least one account for a vtuber being edited', () => {
    const files = ok()
    files['成员'].accounts = {}

    expect(validateFiles(files, { strictFiles: ['成员'] }).some((i) => i.code === 'account-required')).toBe(true)
    expect(validateFiles(files).some((i) => i.code === 'account-required')).toBe(false)
  })

  it('leaves historical files alone when they are not being edited', () => {
    const files = ok()
    files['历史条目'] = { name: { cn: '历史条目' }, accounts: { bilibili: '12.5' } }
    const issues = validateFiles(files, { strictFiles: ['成员'] })
    expect(issues.filter((i) => i.severity === 'error')).toEqual([])
  })
})

describe('diffDocument', () => {
  it('reports field level changes', () => {
    const diff = diffDocument(
      { name: { cn: '旧' }, accounts: { bilibili: '1' } },
      { name: { cn: '新' }, accounts: { bilibili: '1', twitter: 'x' } },
    )
    expect(diff).toEqual([
      { path: 'accounts.twitter', kind: 'added', after: 'x' },
      { path: 'name.cn', kind: 'changed', before: '旧', after: '新' },
    ])
  })

  it('treats arrays atomically', () => {
    const diff = diffDocument({ name: { cn: ['a', 'b'] } }, { name: { cn: ['a', 'c'] } })
    expect(diff).toHaveLength(1)
    expect(diff[0]?.kind).toBe('changed')
  })
})
