<script setup lang="ts">
import { computed, h, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import {
  darkTheme,
  lightTheme,
  NBadge,
  NButton,
  NConfigProvider,
  NDialogProvider,
  NDropdown,
  NMenu,
  NMessageProvider,
  NNotificationProvider,
  type GlobalThemeOverrides,
  type MenuOption,
} from 'naive-ui'
import { loadMeta, metaState } from './composables/meta'
import { loadMe, logout, session } from './composables/session'
import { useDrafts } from './stores/drafts'

const route = useRoute()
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

const activeKey = computed(() => {
  const path = route.path
  if (path.startsWith('/review')) return 'review'
  if (path.startsWith('/admin')) return 'admin'
  if (path.startsWith('/drafts')) return 'drafts'
  if (path.startsWith('/status')) return 'status'
  if (path.startsWith('/new') || path.startsWith('/edit')) return 'create'
  if (path.startsWith('/login')) return 'login'
  return 'home'
})

const menuOptions = computed<MenuOption[]>(() => [
  { label: '首页', key: 'home' },
  { label: '新建', key: 'create' },
  {
    label: () =>
      h('span', { class: 'menu-label' }, [
        '草稿',
        draftCount.value
          ? h(NBadge, { value: draftCount.value, type: 'info', offset: [10, -6], max: 99 })
          : null,
      ]),
    key: 'drafts',
  },
  { label: '查询进度', key: 'status' },
  ...(reviewer.value ? [{ label: '审核台', key: 'review' }] : []),
  ...(reviewer.value?.role === 'admin' ? [{ label: '管理', key: 'admin' }] : []),
])

const destinations: Record<string, string> = {
  home: '/',
  create: '/new?type=vtuber',
  drafts: '/drafts',
  status: '/status',
  review: '/review',
  admin: '/admin',
}

function onMenuSelect(key: string) {
  const target = destinations[key]
  if (target) router.push(target)
}

const accountOptions = [{ label: '退出登录', key: 'logout' }]

async function onAccountSelect(key: string) {
  if (key !== 'logout') return
  await logout()
  router.push('/')
}

onMounted(async () => {
  await Promise.all([loadMeta(), loadMe(), drafts.ensureLoaded()])
})
</script>

<template>
  <n-config-provider :theme="theme" :theme-overrides="themeOverrides">
    <n-message-provider>
      <n-dialog-provider>
        <n-notification-provider>
          <div class="shell">
            <header class="topbar">
              <RouterLink to="/" class="brand">submit<span>.vtbs.moe</span></RouterLink>

              <n-menu
                mode="horizontal"
                responsive
                :value="activeKey"
                :options="menuOptions"
                class="menu"
                @update:value="onMenuSelect"
              />

              <div class="account">
                <n-dropdown v-if="reviewer" trigger="click" :options="accountOptions" @select="onAccountSelect">
                  <n-button quaternary size="small">@{{ reviewer.login }}</n-button>
                </n-dropdown>
                <n-button v-else quaternary size="small" @click="router.push('/login')">登录</n-button>
              </div>
            </header>

            <main class="content">
              <div class="container">
                <RouterView />
              </div>
            </main>

            <footer class="footer">
              <div class="container footer-inner">
                <span v-if="metaState.meta">已收录 {{ metaState.meta.stats.entries.toLocaleString() }} 条资料</span>
                <span class="dot">·</span>
                <span>编辑后提交审核，通过后自动上线</span>
              </div>
            </footer>
          </div>
        </n-notification-provider>
      </n-dialog-provider>
    </n-message-provider>
  </n-config-provider>
</template>

<style scoped>
.shell {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.topbar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 20px;
  height: 56px;
  padding: 0 24px;
  border-bottom: 1px solid var(--border);
  backdrop-filter: blur(10px);
}

.content {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 28px 24px 48px;
}

.brand {
  font-weight: 700;
  font-size: 16px;
  letter-spacing: -0.02em;
  color: inherit;
  white-space: nowrap;
}

.brand span {
  opacity: 0.55;
  font-weight: 500;
}

.menu {
  flex: 1;
  min-width: 0;
}

.account {
  display: flex;
  align-items: center;
}

.footer {
  flex: none;
  padding: 10px 24px;
  border-top: 1px solid var(--border);
  font-size: 12px;
}

.footer-inner {
  display: flex;
  align-items: center;
  gap: 8px;
  opacity: 0.5;
}

.container {
  max-width: 1040px;
  margin: 0 auto;
  width: 100%;
}
</style>

<style>
.menu-label {
  display: inline-flex;
  align-items: center;
}
</style>
