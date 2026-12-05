<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { api } from '../api'
import { session } from '../composables/session'
import { formatTime } from '../format'

interface ReviewerRow {
  githubId: number
  login: string
  role: 'reviewer' | 'admin'
  createdAt: number
  createdBy: string | null
}

interface AuditRow {
  id: number
  at: number
  actor: string
  action: string
  submissionId: string | null
  detail: unknown
}

const reviewers = ref<ReviewerRow[]>([])
const audit = ref<AuditRow[]>([])
const error = ref<string | null>(null)
const message = ref<string | null>(null)
const busy = ref(false)
const form = reactive({ login: '', role: 'reviewer' as 'reviewer' | 'admin' })

async function load() {
  error.value = null
  try {
    const [list, log] = await Promise.all([
      api<{ items: ReviewerRow[] }>('/admin/reviewers'),
      api<{ items: AuditRow[] }>('/admin/audit?limit=80'),
    ])
    reviewers.value = list.items
    audit.value = log.items
  } catch (caught) {
    error.value = (caught as Error).message
  }
}

async function addReviewer() {
  busy.value = true
  error.value = null
  message.value = null
  try {
    await api('/admin/reviewers', { method: 'POST', body: JSON.stringify(form) })
    message.value = `已添加 @${form.login}`
    form.login = ''
    await load()
  } catch (caught) {
    error.value = (caught as Error).message
  } finally {
    busy.value = false
  }
}

async function removeReviewer(row: ReviewerRow) {
  if (!confirm(`确定移除 @${row.login}？`)) return
  busy.value = true
  error.value = null
  try {
    await api(`/admin/reviewers/${row.githubId}`, { method: 'DELETE' })
    message.value = `已移除 @${row.login}`
    await load()
  } catch (caught) {
    error.value = (caught as Error).message
  } finally {
    busy.value = false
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
  <div v-if="message" class="notice">{{ message }}</div>

  <div class="card">
    <h2>审核员</h2>
    <p class="muted small">只有名单内的 GitHub 账号可以登录审核台。</p>

    <table>
      <thead>
        <tr>
          <th>GitHub</th>
          <th>角色</th>
          <th>添加时间</th>
          <th>添加人</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in reviewers" :key="row.githubId">
          <td>
            <a :href="`https://github.com/${row.login}`" target="_blank" rel="noreferrer noopener">@{{ row.login }}</a>
            <span v-if="row.githubId === session.me?.reviewer?.github_id" class="badge">你</span>
          </td>
          <td>
            <span class="badge" :class="row.role === 'admin' ? 'ok' : ''">{{ row.role }}</span>
          </td>
          <td class="muted small">{{ formatTime(row.createdAt) }}</td>
          <td class="muted small">{{ row.createdBy || '—' }}</td>
          <td>
            <button class="btn sm danger" :disabled="busy" @click="removeReviewer(row)">移除</button>
          </td>
        </tr>
      </tbody>
    </table>

    <div class="row" style="margin-top: 16px; align-items: flex-end">
      <div class="field" style="margin: 0; flex: 1; min-width: 180px">
        <label>GitHub 用户名</label>
        <input v-model="form.login" placeholder="octocat" />
      </div>
      <div class="field" style="margin: 0; width: 130px">
        <label>角色</label>
        <select v-model="form.role">
          <option value="reviewer">reviewer</option>
          <option value="admin">admin</option>
        </select>
      </div>
      <button class="btn primary" :disabled="busy || !form.login.trim()" @click="addReviewer">添加</button>
    </div>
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
  </div>
</template>
