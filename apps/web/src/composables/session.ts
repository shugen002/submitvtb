import { reactive } from 'vue'
import { api } from '../api'
import type { Me } from '../types'

export const session = reactive<{ me: Me | null; loading: boolean }>({ me: null, loading: false })

let pending: Promise<Me | null> | null = null

export function loadMe(force = false): Promise<Me | null> {
  if (session.me && !force) return Promise.resolve(session.me)
  if (pending) return pending

  session.loading = true
  pending = api<Me>('/auth/me')
    .then((me) => {
      session.me = me
      return me
    })
    .catch(() => {
      session.me = null
      return null
    })
    .finally(() => {
      session.loading = false
      pending = null
    })

  return pending
}

export async function logout(): Promise<void> {
  await api('/auth/logout', { method: 'POST' })
  session.me = null
}

export function useSession() {
  return { session, loadMe, logout }
}
