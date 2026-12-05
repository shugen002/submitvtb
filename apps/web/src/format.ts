export function formatTime(ts: number | null | undefined): string {
  if (!ts) return '—'
  return new Date(ts).toLocaleString('zh-CN', { hour12: false })
}

export function shortSha(sha: string | null | undefined): string {
  return sha ? sha.slice(0, 7) : '—'
}

export function relativeTime(ts: number): string {
  const diff = Date.now() - ts
  const minutes = Math.round(diff / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  return `${Math.round(hours / 24)} 天前`
}

export const submissionStatusLabels: Record<string, string> = {
  pending: '待审核',
  observed: '观察中',
  approved: '已通过',
  rejected: '已驳回',
}

export const caseStatusLabels = submissionStatusLabels

export const caseStatusTypes: Record<string, 'default' | 'info' | 'success' | 'error' | 'warning'> = {
  pending: 'warning',
  observed: 'info',
  approved: 'success',
  rejected: 'error',
}

export const changeResultLabels: Record<string, string> = {
  pending: '待处理',
  applied: '已上线',
  skipped: '未变更',
  conflict: '冲突',
}
