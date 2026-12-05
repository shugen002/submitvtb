<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { API_BASE, api } from '../api'
import { loadMe, session } from '../composables/session'
import type { Reviewer } from '../types'

const route = useRoute()
const router = useRouter()

const redirect = computed(() => String(route.query.redirect ?? '/review'))
const loginHref = computed(
  () => `${API_BASE}/auth/github?redirect=${encodeURIComponent(redirect.value)}`,
)
const errorParam = computed(() => route.query.error)

const bootstrap = reactive({ token: '', login: '' })
const bootstrapping = ref(false)
const bootstrapError = ref<string | null>(null)

async function doBootstrap() {
  bootstrapping.value = true
  bootstrapError.value = null
  try {
    await api<{ reviewer: Reviewer }>('/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(bootstrap),
    })
    await loadMe(true)
    await router.push('/review')
  } catch (caught) {
    bootstrapError.value = (caught as Error).message
  } finally {
    bootstrapping.value = false
  }
}
</script>

<template>
  <h1>登录审核台</h1>

  <div v-if="session.me?.reviewer" class="card">
    <div class="notice">已登录为 @{{ session.me.reviewer.login }}（{{ session.me.reviewer.role }}）</div>
    <RouterLink class="btn primary" to="/review">进入审核台</RouterLink>
  </div>

  <div v-else class="card">
    <p>
      审核台只对名单内的 GitHub 账号开放。登录仅用于确认身份，审核操作全部在本站完成，不会再向 GitHub 提交 Issue 或 PR。
    </p>
    <a class="btn primary" :href="loginHref">使用 GitHub 登录</a>

    <div v-if="errorParam === 'not_allowed'" class="error" style="margin-top: 14px">
      该 GitHub 账号不在审核员名单里，请联系管理员添加。
    </div>
  </div>

  <div v-if="session.me?.bootstrapAvailable" class="card">
    <h2>初始化第一名管理员</h2>
    <p class="muted small">
      审核员表为空时可用。令牌来自 Worker secret <code>ADMIN_BOOTSTRAP_TOKEN</code>，创建成功后该入口自动失效。
    </p>
    <div v-if="bootstrapError" class="error">{{ bootstrapError }}</div>
    <div class="grid two">
      <div class="field">
        <label>初始化令牌</label>
        <input v-model="bootstrap.token" type="password" autocomplete="off" />
      </div>
      <div class="field">
        <label>GitHub 用户名</label>
        <input v-model="bootstrap.login" placeholder="octocat" autocomplete="off" />
      </div>
    </div>
    <button class="btn" :disabled="bootstrapping || !bootstrap.token || !bootstrap.login" @click="doBootstrap">
      {{ bootstrapping ? '创建中…' : '创建管理员' }}
    </button>
  </div>
</template>
