<script setup lang="ts">
import { computed, h, onMounted } from 'vue'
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
  NScrollbar,
  type GlobalThemeOverrides,
  type MenuOption,
} from 'naive-ui'
import { loadMeta, metaState } from './composables/meta'
import { loadMe, logout, session } from './composables/session'
import { isDark, setThemeMode, useTheme, type ThemeMode } from './composables/theme'
import { useDrafts } from './stores/drafts'

const route = useRoute()
const router = useRouter()
const drafts = useDrafts()
const draftCount = drafts.count
const reviewer = computed(() => session.me?.reviewer ?? null)
const { mode } = useTheme()

const darkOverrides: GlobalThemeOverrides = {
  common: {
    primaryColor: '#ff8ab8',
    primaryColorHover: '#ffa6c9',
    primaryColorPressed: '#ef6ba2',
    primaryColorSuppl: '#ffa6c9',
    bodyColor: '#17111a',
    cardColor: '#1e1521',
    modalColor: '#1e1521',
    popoverColor: '#1e1521',
    inputColor: '#251a29',
    borderColor: 'rgba(255, 170, 205, 0.16)',
    dividerColor: 'rgba(255, 170, 205, 0.14)',
    textColorBase: '#f7e9f0',
    textColor1: '#f7e9f0',
    textColor2: '#e6d0dc',
    textColor3: '#bda0b0',
    hoverColor: 'rgba(255, 138, 184, 0.12)',
    tableColor: 'transparent',
    borderRadius: '10px',
    scrollbarColor: 'rgba(255, 138, 184, 0.32)',
    scrollbarColorHover: 'rgba(255, 138, 184, 0.55)',
  },
}

const lightOverrides: GlobalThemeOverrides = {
  common: {
    primaryColor: '#ff6fa5',
    primaryColorHover: '#ff8bb8',
    primaryColorPressed: '#ea5a92',
    primaryColorSuppl: '#ff8bb8',
    bodyColor: '#fff4f8',
    cardColor: '#ffffff',
    modalColor: '#ffffff',
    popoverColor: '#ffffff',
    inputColor: '#fffafc',
    borderColor: 'rgba(255, 120, 170, 0.22)',
    dividerColor: 'rgba(255, 120, 170, 0.18)',
    textColorBase: '#3a2530',
    textColor1: '#3a2530',
    textColor2: '#5b4350',
    textColor3: '#8a6d7c',
    hoverColor: 'rgba(255, 111, 165, 0.1)',
    tableColor: 'transparent',
    borderRadius: '10px',
    scrollbarColor: 'rgba(255, 111, 165, 0.32)',
    scrollbarColorHover: 'rgba(255, 111, 165, 0.55)',
  },
}

const theme = computed(() => (isDark.value ? darkTheme : lightTheme))
const themeOverrides = computed(() => (isDark.value ? darkOverrides : lightOverrides))

const themeIcon = computed(() => (mode.value === 'auto' ? '🌓' : mode.value === 'light' ? '☀️' : '🌙'))
const themeLabel = computed(() => (mode.value === 'auto' ? '跟随系统' : mode.value === 'light' ? '浅色' : '深色'))

const themeOptions = computed(() => {
  const mark = (value: ThemeMode) => (mode.value === value ? '✓ ' : '　')
  return [
    { label: `${mark('auto')}跟随系统`, key: 'auto' },
    { label: `${mark('light')}浅色`, key: 'light' },
    { label: `${mark('dark')}深色`, key: 'dark' },
  ]
})

function onThemeSelect(key: string) {
  setThemeMode(key as ThemeMode)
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

              <div class="actions">
                <n-dropdown trigger="click" :options="themeOptions" @select="onThemeSelect">
                  <n-button quaternary size="small" :title="`主题：${themeLabel}`">{{ themeIcon }}</n-button>
                </n-dropdown>

                <n-dropdown v-if="reviewer" trigger="click" :options="accountOptions" @select="onAccountSelect">
                  <n-button quaternary size="small">@{{ reviewer.login }}</n-button>
                </n-dropdown>
                <n-button v-else quaternary size="small" @click="router.push('/login')">登录</n-button>
              </div>
            </header>

            <main class="content">
              <n-scrollbar class="scroll">
                <div class="page">
                  <div class="container">
                    <RouterView />
                  </div>
                </div>
              </n-scrollbar>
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
  background: var(--bg);
}

.topbar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 20px;
  height: 56px;
  padding: 0 24px;
  background: var(--panel);
  border-bottom: 1px solid var(--border);
}

.content {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.scroll {
  height: 100%;
}

.page {
  padding: 28px 24px 48px;
}

.brand {
  font-weight: 700;
  font-size: 16px;
  letter-spacing: -0.02em;
  color: var(--text);
  white-space: nowrap;
}

.brand span {
  color: var(--accent);
  font-weight: 500;
}

.menu {
  flex: 1;
  min-width: 0;
}

.actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.footer {
  flex: none;
  padding: 10px 24px;
  background: var(--panel);
  border-top: 1px solid var(--border);
  font-size: 12px;
}

.footer-inner {
  display: flex;
  align-items: center;
  gap: 8px;
  opacity: 0.55;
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
