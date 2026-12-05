<script setup lang="ts">
import { computed, h, onMounted, ref } from 'vue'
import {
  NButton,
  NCard,
  NDataTable,
  NDescriptions,
  NDescriptionsItem,
  NInput,
  NSpace,
  NSwitch,
  NTab,
  NTabs,
  NTag,
  useMessage,
  type DataTableColumns,
} from 'naive-ui'
import { api } from '../api'
import { session } from '../composables/session'
import { formatTime } from '../format'
import type { AdminReason } from '../types'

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

const message = useMessage()

const audit = ref<AuditRow[]>([])
const policy = ref<Policy | null>(null)
const items = ref<AdminReason[]>([])
const error = ref<string | null>(null)
const loading = ref(false)
const tab = ref<'observe' | 'reject'>('observe')
const draftLabel = ref('')
const busy = ref(false)

const observeItems = computed(() => items.value.filter((item) => item.kind === 'observe'))
const rejectItems = computed(() => items.value.filter((item) => item.kind === 'reject'))

const columns: DataTableColumns<AuditRow> = [
  { title: '时间', key: 'at', width: 170, render: (row) => formatTime(row.at) },
  { title: '操作者', key: 'actor', width: 140, render: (row) => `@${row.actor}` },
  {
    title: '动作',
    key: 'action',
    width: 100,
    render: (row) => h(NTag, { size: 'small', bordered: false }, { default: () => actionLabel(row.action) }),
  },
  { title: '编号', key: 'submissionId', width: 170, render: (row) => row.submissionId ?? '—' },
  { title: '详情', key: 'detail', ellipsis: { tooltip: true }, render: (row) => describeAudit(row) },
]

function actionLabel(action: string): string {
  if (action === 'approve') return '通过'
  if (action === 'observe') return '观察'
  if (action === 'reject') return '驳回'
  return action
}

interface AuditDetail {
  applied?: string[]
  skipped?: unknown[]
  reasons?: string[]
  note?: string
  login?: string
  role?: string
}

function describeAudit(row: AuditRow): string {
  const detail = (row.detail ?? null) as AuditDetail | null
  if (!detail) return '—'

  if (row.action === 'approve') {
    const applied = detail.applied?.length ?? 0
    const skipped = detail.skipped?.length ?? 0
    return `上线 ${applied} 项${skipped ? `，跳过 ${skipped} 项` : ''}`
  }
  if (row.action === 'observe' || row.action === 'reject') {
    return [...(detail.reasons ?? []), detail.note].filter(Boolean).join('；') || '—'
  }
  if (row.action === 'reviewer.upsert') return `审核员 @${detail.login}（${detail.role}）`
  if (row.action === 'reviewer.remove') return `移除 @${detail.login}`
  return JSON.stringify(detail)
}

async function load() {
  loading.value = true
  error.value = null
  try {
    const [log, pol, reasons] = await Promise.all([
      api<{ items: AuditRow[] }>('/admin/audit?limit=100'),
      api<Policy>('/admin/policy'),
      api<{ items: AdminReason[] }>('/admin/reasons'),
    ])
    audit.value = log.items
    policy.value = pol
    items.value = reasons.items
  } catch (caught) {
    error.value = (caught as Error).message
  } finally {
    loading.value = false
  }
}

async function addReason() {
  const label = draftLabel.value.trim()
  if (label.length < 2) return
  busy.value = true
  try {
    await api('/admin/reasons', { method: 'POST', body: JSON.stringify({ kind: tab.value, label }) })
    draftLabel.value = ''
    await load()
  } catch (caught) {
    message.error((caught as Error).message)
  } finally {
    busy.value = false
  }
}

async function toggleReason(item: AdminReason) {
  try {
    await api(`/admin/reasons/${item.id}`, {
      method: 'POST',
      body: JSON.stringify({ active: !item.active }),
    })
    await load()
  } catch (caught) {
    message.error((caught as Error).message)
  }
}

async function removeReason(item: AdminReason) {
  try {
    await api(`/admin/reasons/${item.id}`, { method: 'DELETE' })
    await load()
  } catch (caught) {
    message.error((caught as Error).message)
  }
}

onMounted(load)
</script>

<template>
  <div class="head">
    <h1>管理</h1>
    <n-button quaternary :loading="loading" @click="load">刷新</n-button>
  </div>

  <div v-if="error" class="error-text">{{ error }}</div>

  <n-card :bordered="false" class="card" title="审核权限">
    <n-descriptions :column="2" label-placement="left" bordered size="small">
      <n-descriptions-item label="组织">{{ policy?.org ?? '—' }} 的成员</n-descriptions-item>
      <n-descriptions-item label="仓库">{{ policy?.repo ?? '—' }} 的协作者</n-descriptions-item>
      <n-descriptions-item label="管理员">{{ policy?.adminRule ?? '—' }}</n-descriptions-item>
      <n-descriptions-item label="当前账号">
        @{{ session.me?.reviewer?.login }}（{{ session.me?.reviewer?.role }}）
      </n-descriptions-item>
    </n-descriptions>
    <p class="muted small" style="margin: 12px 0 0">权限由 GitHub 在登录时判定，这里没有名单要维护。</p>
  </n-card>

  <n-card :bordered="false" class="card" title="审核理由">
    <p class="muted small">观察和驳回时可以多选这些理由，审核页也会实时读这里。</p>
    <n-tabs v-model:value="tab" type="line">
      <n-tab name="observe" :tab="`观察（${observeItems.length}）`" />
      <n-tab name="reject" :tab="`驳回（${rejectItems.length}）`" />
    </n-tabs>

    <div class="reason-list">
      <div v-for="item in (tab === 'observe' ? observeItems : rejectItems)" :key="item.id" class="reason-row">
        <span :class="{ disabled: !item.active }">{{ item.label }}</span>
        <n-space align="center">
          <n-switch :value="item.active" size="small" @update:value="() => toggleReason(item)" />
          <n-button size="tiny" quaternary type="error" @click="removeReason(item)">删除</n-button>
        </n-space>
      </div>
      <div v-if="!(tab === 'observe' ? observeItems : rejectItems).length" class="muted small">还没有理由</div>
    </div>

    <n-space style="margin-top: 14px">
      <n-input v-model:value="draftLabel" placeholder="新增一条理由" style="max-width: 320px" @keyup.enter="addReason" />
      <n-button type="primary" :loading="busy" :disabled="draftLabel.trim().length < 2" @click="addReason">
        添加
      </n-button>
    </n-space>
  </n-card>

  <n-card :bordered="false" class="card" title="操作日志">
    <n-data-table :columns="columns" :data="audit" :bordered="false" :single-line="false" size="small" :pagination="{ pageSize: 20 }" />
  </n-card>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 18px;
}

.head h1 {
  font-size: 22px;
  margin: 0;
}

.card {
  border-radius: 12px;
  margin-bottom: 16px;
}

.reason-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
}

.reason-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 4px;
  border-bottom: 1px solid rgba(127, 127, 127, 0.14);
}

.reason-row:last-child {
  border-bottom: 0;
}

.disabled {
  opacity: 0.4;
  text-decoration: line-through;
}

.error-text {
  color: #d03050;
  margin-bottom: 12px;
}
</style>
