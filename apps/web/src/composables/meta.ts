import { reactive } from 'vue'
import { api } from '../api'
import type { Me, Meta } from '../types'

export const metaState = reactive<{ meta: Meta | null; loading: boolean; error: string | null }>({
  meta: null,
  loading: false,
  error: null,
})

let pending: Promise<Meta | null> | null = null

export function loadMeta(): Promise<Meta | null> {
  if (metaState.meta) return Promise.resolve(metaState.meta)
  if (pending) return pending

  metaState.loading = true
  pending = api<Meta>('/meta')
    .then((meta) => {
      metaState.meta = meta
      return meta
    })
    .catch((error: Error) => {
      metaState.error = error.message
      return null
    })
    .finally(() => {
      metaState.loading = false
      pending = null
    })

  return pending
}

export function useMeta() {
  return { state: metaState, load: loadMeta }
}
