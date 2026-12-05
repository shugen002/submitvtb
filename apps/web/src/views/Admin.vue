<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api } from '../api'
import { session } from '../composables/session'
import { formatTime } from '../format'

interface AuditRow {
  id: number
  at: number
  actor: string
  action: string
  submissionId: string | null
  detail: unknown
}

interface Policy {
  org: string
  repo: string
  rule: string
  adminRule: string
}

const audit = ref<AuditRow[]>([])
const policy = ref<Policy | null>(null)
const error = ref<string | null>(null)

async function load() {
  error.value = null
  try {
    const [log, pol] = await Promise.all([
      api<{ items: AuditRow[] }>('/admin/audit?limit=100'),
      api<Policy>('/admin/policy'),
    ])
    audit.value = log.items
    policy.value = pol
  } catch (caught) {
    error.value = (caught as Error).message
  }
}

onMounted(load)
</script>

<template>
  <div class="row between">
    <h1>管理</h1>
    <button class="btn sm" @click="load">刷新</button>
  </div>

  <div v-if="error" class="error">{{ error }}</div>

  <div class="card">
    <h2>审核权限</h2>
    <p class="muted small">由 GitHub 在登录时判定，没有本地名单需要维护。</p>
    <dl class="kv">
      <dt>组织</dt>
      <dd>{{ policy?.org ?? '—' }} 的成员</dd>
      <dt>仓库</dt>
      <dd>{{ policy?.repo ?? '—' }} 的协作者（read 及以上）</dd>
      <dt>管理员</dt>
      <dd>{{ policy?.adminRule ?? '—' }}</dd>
      <dt>当前账号</dt>
      <dd>@{{ session.me?.reviewer?.login }}（{{ session.me?.reviewer?.role }}）</dd>
    </dl>
  </div>

  <div class="card">
    <h2>操作日志</h2>
    <table>
      <thead>
        <tr>
          <th>时间</th>
          <th>操作者</th>
          <th>动作</th>
          <th>提交</th>
          <th>详情</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in audit" :key="row.id">
          <td class="muted small">{{ formatTime(row.at) }}</td>
          <td>@{{ row.actor }}</td>
          <td>{{ row.action }}</td>
          <td class="mono small">{{ row.submissionId || '—' }}</td>
          <td class="muted small mono">{{ row.detail ? JSON.stringify(row.detail) : '—' }}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="!audit.length" class="muted small">还没有记录。</p>
  </div>
</template>
