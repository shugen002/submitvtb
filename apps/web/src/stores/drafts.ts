import { computed, reactive } from 'vue'
import { get, set } from 'idb-keyval'
import type { Draft, VtbFile } from '../types'

const STORAGE_KEY = 'submit-vdb:drafts:v1'

interface DraftState {
  items: Record<string, Draft>
  loaded: boolean
}

const state = reactive<DraftState>({ items: {}, loaded: false })

async function persist(): Promise<void> {
  await set(STORAGE_KEY, JSON.parse(JSON.stringify(state.items)) as Record<string, Draft>)
}

async function ensureLoaded(): Promise<void> {
  if (state.loaded) return
  const stored = await get<Record<string, Draft>>(STORAGE_KEY)
  state.items = stored ?? {}
  state.loaded = true
}

export interface SubmitChange {
  file: string
  action: 'put' | 'delete'
  content?: VtbFile
  baseBlobSha?: string
}

function isDirty(draft: Draft): boolean {
  if (draft.deleting) return true
  return JSON.stringify(draft.content) !== JSON.stringify(draft.original ?? null)
}

export function useDrafts() {
  const items = computed(() => Object.values(state.items).sort((a, b) => b.updatedAt - a.updatedAt))
  const count = computed(() => items.value.filter(isDirty).length)

  return {
    state,
    items,
    count,
    ensureLoaded,
    dirty: isDirty,

    async put(file: string, content: VtbFile, options: { baseBlobSha?: string; original?: VtbFile; deleting?: boolean } = {}) {
      await ensureLoaded()
      state.items[file] = {
        file,
        content,
        original: options.original ?? state.items[file]?.original,
        baseBlobSha: options.baseBlobSha ?? state.items[file]?.baseBlobSha,
        deleting: options.deleting ?? false,
        updatedAt: Date.now(),
      }
      await persist()
    },

    async remove(file: string) {
      await ensureLoaded()
      delete state.items[file]
      await persist()
    },

    async clear() {
      state.items = {}
      await persist()
    },

    async toChanges(): Promise<SubmitChange[]> {
      await ensureLoaded()
      return items.value
        .filter(isDirty)
        .map((draft) =>
          draft.deleting
            ? { file: draft.file, action: 'delete' as const }
            : {
                file: draft.file,
                action: 'put' as const,
                content: draft.content,
                baseBlobSha: draft.baseBlobSha,
              },
        )
    },
  }
}
