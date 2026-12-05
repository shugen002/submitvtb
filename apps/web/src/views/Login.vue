<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { API_BASE } from '../api'
import { session } from '../composables/session'

const route = useRoute()

const redirect = computed(() => String(route.query.redirect ?? '/review'))
const loginHref = computed(
  () => `${API_BASE}/auth/github?redirect=${encodeURIComponent(redirect.value)}`,
)

const errorParam = computed(() => route.query.error)
const reason = computed(() => String(route.query.reason ?? ''))
const policy = computed(() => session.me?.policy)
</script>

<template>
  <h1>登录审核台</h1>

  <div v-if="session.me?.reviewer" class="card">
    <div class="notice">
      已登录为 @{{ session.me.reviewer.login }}（{{ session.me.reviewer.role === 'admin' ? '管理员' : '审核员' }}）
    </div>
    <RouterLink class="btn primary" to="/review">进入审核台</RouterLink>
  </div>

  <div v-else class="card">
    <p>
      审核权限直接来自 GitHub，本站不维护名单：
      <strong>{{ policy?.org ?? 'dd-center' }}</strong> 的组织成员，
      或者 <strong>{{ policy?.repo ?? 'dd-center/vdb' }}</strong> 的仓库协作者，都可以登录。
    </p>
    <p class="muted small">
      登录只用于确认「你是 @someone」。审核操作全部在本站完成，不会再向 GitHub 提交 Issue 或 PR；
      批准时会以服务端身份提交到 vdb 仓库。
    </p>
    <a class="btn primary" :href="loginHref">使用 GitHub 登录</a>

    <div v-if="errorParam === 'not_allowed'" class="error" style="margin-top: 14px">
      这个 GitHub 账号没有审核权限：{{ reason || '既不是组织成员，也不是仓库协作者' }}。
      如果你应该有权限，确认一下 OAuth 授权时是否勾选了读取组织成员（read:org），或者直接联系组织管理员。
    </div>
    <div v-else-if="errorParam" class="error" style="margin-top: 14px">登录失败：{{ errorParam }}</div>
  </div>
</template>
