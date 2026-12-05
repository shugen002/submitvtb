<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { NAlert, NButton, NCard, NSpace } from 'naive-ui'
import { API_BASE } from '../api'
import { session } from '../composables/session'

const route = useRoute()

const redirect = computed(() => String(route.query.redirect ?? '/review'))
const loginHref = computed(() => `${API_BASE}/auth/github?redirect=${encodeURIComponent(redirect.value)}`)

const errorParam = computed(() => route.query.error)
const reason = computed(() => String(route.query.reason ?? ''))
const policy = computed(() => session.me?.policy)
</script>

<template>
  <div class="head">
    <h1>登录</h1>
  </div>

  <n-card v-if="session.me?.reviewer" :bordered="false" class="card">
    <n-alert type="success" :bordered="false">
      已登录为 @{{ session.me.reviewer.login }}（{{ session.me.reviewer.role === 'admin' ? '管理员' : '审核员' }}）
    </n-alert>
    <n-space style="margin-top: 16px">
      <RouterLink to="/review">
        <n-button type="primary">进入审核台</n-button>
      </RouterLink>
    </n-space>
  </n-card>

  <n-card v-else :bordered="false" class="card">
    <p class="lead">审核权限直接来自 GitHub，本站不维护名单。</p>
    <p class="muted">
      <strong>{{ policy?.org ?? 'dd-center' }}</strong> 的组织成员，或
      <strong>{{ policy?.repo ?? 'dd-center/vdb' }}</strong> 的仓库协作者，都可以登录审核。
    </p>
    <p class="muted small">
      登录只用于确认你是谁。审核操作都在本站完成，通过后自动发布，不需要你懂 git 或开 PR。
    </p>

    <n-space style="margin-top: 20px">
      <n-button type="primary" size="large" tag="a" :href="loginHref">使用 GitHub 登录</n-button>
    </n-space>

    <n-alert v-if="errorParam === 'not_allowed'" type="error" :bordered="false" style="margin-top: 18px">
      这个 GitHub 账号没有审核权限：{{ reason || '既不是组织成员，也不是仓库协作者' }}。
    </n-alert>
    <n-alert v-else-if="errorParam" type="error" :bordered="false" style="margin-top: 18px">
      登录失败：{{ errorParam }}
    </n-alert>
  </n-card>
</template>

<style scoped>
.head {
  margin-bottom: 18px;
}

.head h1 {
  font-size: 22px;
  margin: 0;
}

.card {
  border-radius: 12px;
  max-width: 620px;
}

.lead {
  font-size: 15px;
  margin: 0 0 8px;
}

p {
  margin: 0 0 10px;
}
</style>
