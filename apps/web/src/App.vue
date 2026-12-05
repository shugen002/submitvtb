<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { RouterLink, RouterView, useRouter } from 'vue-router'
import { loadMeta, metaState } from './composables/meta'
import { loadMe, logout, session } from './composables/session'
import { useDrafts } from './stores/drafts'

const router = useRouter()
const drafts = useDrafts()
const draftCount = drafts.count
const reviewer = computed(() => session.me?.reviewer ?? null)

onMounted(async () => {
  await Promise.all([loadMeta(), loadMe(), drafts.ensureLoaded()])
})

async function onLogout() {
  await logout()
  router.push('/')
}
</script>

<template>
  <header class="topbar">
    <RouterLink to="/" class="brand">submit<span>.vtbs.moe</span></RouterLink>
    <nav>
      <RouterLink to="/">浏览</RouterLink>
      <RouterLink to="/new">新建</RouterLink>
      <RouterLink to="/drafts">
        草稿<span v-if="draftCount" class="pill">{{ draftCount }}</span>
      </RouterLink>
      <RouterLink to="/status">查询</RouterLink>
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
    <template v-if="metaState.meta">
      数据源 {{ metaState.meta.repo }}@{{ metaState.meta.branch }} · 共 {{ metaState.meta.stats.entries.toLocaleString() }} 条 ·
      审核通过后由服务端提交 git
    </template>
  </footer>
</template>
