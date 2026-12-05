<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink, RouterView, useRouter } from 'vue-router'
import {
  darkTheme,
  lightTheme,
  NConfigProvider,
  NDialogProvider,
  NMessageProvider,
  NNotificationProvider,
  type GlobalThemeOverrides,
} from 'naive-ui'
import { loadMeta, metaState } from './composables/meta'
import { loadMe, logout, session } from './composables/session'
import { useDrafts } from './stores/drafts'

const router = useRouter()
const drafts = useDrafts()
const draftCount = drafts.count
const reviewer = computed(() => session.me?.reviewer ?? null)

const media = window.matchMedia('(prefers-color-scheme: dark)')
const isDark = ref(media.matches)
const onSchemeChange = (event: MediaQueryListEvent) => {
  isDark.value = event.matches
}
media.addEventListener('change', onSchemeChange)
onBeforeUnmount(() => media.removeEventListener('change', onSchemeChange))

const theme = computed(() => (isDark.value ? darkTheme : lightTheme))
const themeOverrides: GlobalThemeOverrides = {
  common: {
    primaryColor: '#5b8cff',
    primaryColorHover: '#7aa2ff',
    primaryColorPressed: '#4a7aee',
    primaryColorSuppl: '#7aa2ff',
    borderRadius: '8px',
  },
}

onMounted(async () => {
  await Promise.all([loadMeta(), loadMe(), drafts.ensureLoaded()])
})

async function onLogout() {
  await logout()
  router.push('/')
}
</script>

<template>
  <n-config-provider :theme="theme" :theme-overrides="themeOverrides">
    <n-message-provider>
      <n-dialog-provider>
        <n-notification-provider>
          <div class="app">
            <header class="topbar">
              <RouterLink to="/" class="brand">submit<span>.vtbs.moe</span></RouterLink>
              <nav>
                <RouterLink to="/">首页</RouterLink>
                <RouterLink to="/drafts">
                  草稿<span v-if="draftCount" class="pill">{{ draftCount }}</span>
                </RouterLink>
                <RouterLink to="/status">查询进度</RouterLink>
                <RouterLink v-if="reviewer" to="/review">审核台</RouterLink>
                <RouterLink v-if="reviewer?.role === 'admin'" to="/admin">管理</RouterLink>
                <RouterLink v-if="!reviewer" to="/login">登录</RouterLink>
                <button v-else class="link" title="退出登录" @click="onLogout">@{{ reviewer.login }}</button>
              </nav>
            </header>

            <main class="container">
              <RouterView />
            </main>

            <footer class="footer">
              <span v-if="metaState.meta">已收录 {{ metaState.meta.stats.entries.toLocaleString() }} 条资料</span>
              <span class="dot">·</span>
              <span>编辑后提交审核，通过后自动上线</span>
            </footer>
          </div>
        </n-notification-provider>
      </n-dialog-provider>
    </n-message-provider>
  </n-config-provider>
</template>
