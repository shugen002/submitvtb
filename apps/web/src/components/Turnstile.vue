<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps<{ siteKey: string }>()
const emit = defineEmits<{ (e: 'token', token: string): void }>()

const container = ref<HTMLElement | null>(null)
let widgetId: string | null = null

let scriptPromise: Promise<void> | null = null

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.async = true
      script.onload = () => resolve()
      script.onerror = () => reject(new Error('Turnstile 脚本加载失败'))
      document.head.appendChild(script)
    })
  }
  return scriptPromise
}

onMounted(async () => {
  if (!props.siteKey) return
  try {
    await loadScript()
    if (!window.turnstile || !container.value) return
    widgetId = window.turnstile.render(container.value, {
      sitekey: props.siteKey,
      theme: 'auto',
      callback: (token) => emit('token', token),
      'expired-callback': () => emit('token', ''),
      'error-callback': () => emit('token', ''),
    })
  } catch {
    // Widget is best-effort; the server still validates the token if required.
  }
})

onBeforeUnmount(() => {
  if (widgetId && window.turnstile) window.turnstile.reset(widgetId)
})
</script>

<template>
  <div ref="container" class="turnstile"></div>
</template>
