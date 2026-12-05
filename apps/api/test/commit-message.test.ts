import { describe, expect, it } from 'vitest'
import { buildCommitMessage, type CommitContext } from '../src/commit-message'

const content = (name: string, uid?: string) => ({
  name: { cn: name },
  ...(uid ? { accounts: { bilibili: uid } } : {}),
})

describe('buildCommitMessage', () => {
  it('names a new VTuber with its bilibili uid', () => {
    const entries: CommitContext[] = [
      { file: '某人', action: 'put', existed: false, after: content('某人', '123456') },
    ]

    const message = buildCommitMessage('reviewer', 'C-261206-4F2A', entries, '初见')
    expect(message.split('\n')[0]).toBe('新增 某人 (uid: 123456)')
    expect(message).toContain('case: C-261206-4F2A')
    expect(message).toContain('reviewer: @reviewer')
    expect(message).toContain('note: 初见')
  })

  it('omits the uid when there is no bilibili account', () => {
    const entries: CommitContext[] = [
      { file: '某社团', action: 'put', existed: false, after: content('某社团') },
    ]
    expect(buildCommitMessage('r', 'C-261206-0001', entries).split('\n')[0]).toBe('新增 某社团')
  })

  it('marks updates', () => {
    const entries: CommitContext[] = [
      { file: '某人', action: 'put', existed: true, after: content('某人', '42') },
    ]
    expect(buildCommitMessage('r', 'C-261206-0002', entries).split('\n')[0]).toBe('修改 某人 (uid: 42)')
  })

  it('uses the previous content when deleting', () => {
    const entries: CommitContext[] = [
      { file: '某人', action: 'delete', existed: true, before: content('某人', '777') },
    ]
    expect(buildCommitMessage('r', 'C-261206-0003', entries).split('\n')[0]).toBe('移除 某人 (uid: 777)')
  })

  it('falls back to the filename when no name is available', () => {
    const entries: CommitContext[] = [{ file: '无名条目', action: 'delete', existed: true }]
    expect(buildCommitMessage('r', 'C-261206-0004', entries).split('\n')[0]).toBe('移除 无名条目')
  })
})
