import { computed, ref, watch } from 'vue'

export type ThemeMode = 'auto' | 'light' | 'dark'

const STORAGE_KEY = 'svdb:theme'
const media = window.matchMedia('(prefers-color-scheme: dark)')

function readStored(): ThemeMode {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : 'auto'
  } catch {
    return 'auto'
  }
}

const mode = ref<ThemeMode>(readStored())
const systemDark = ref(media.matches)

media.addEventListener('change', (event) => {
  systemDark.value = event.matches
})

export const isDark = computed(() =>
  mode.value === 'auto' ? systemDark.value : mode.value === 'dark',
)

// Drives the CSS variables in styles.css, so the shell follows the choice
// even when it disagrees with the OS.
watch(
  isDark,
  (dark) => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  },
  { immediate: true },
)

export function setThemeMode(next: ThemeMode) {
  mode.value = next
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // private mode: keep the in-memory choice
  }
}

export function useTheme() {
  return { mode, isDark, setThemeMode }
}
