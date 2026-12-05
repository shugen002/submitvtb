<script setup lang="ts">
import { h, onMounted, ref } from 'vue'
import {
  NButton,
  NCard,
  NDataTable,
  NDescriptions,
  NDescriptionsItem,
  NTag,
  type DataTableColumns,
} from 'naive-ui'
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
const loading = ref(false)

const columns: DataTableColumns<AuditRow> = [
  { title: '时间', key: 'at', width: 170, render: (row) => formatTime(row.at) },
  { title: '操作者', key: 'actor', width: 140, render: (row) => `@${row.actor}` },
  {
    title: '动作',
    key: 'action',
    width: 120,
    render: (row) =>
      h(NTag, { size: 'small', bordered: false }, { default: () => actionLabel(row.action) }),
  },
  { title: '提交', key: 'submissionId', width: 180, render: (row) => row.submissionId ?? '—' },
  {
    title: '详情',
    key: 'detail',
    ellipsis: { tooltip: true },
    render: (row) => describeAudit(row),
  },
]

function actionLabel(action: string): string {
  if (action === 'approve') return '通过'
  if (action === 'reject') return '驳回'
  return action
}

interface AuditDetail {
  applied?: string[]
  skipped?: unknown[]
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
  if (row.action === 'reject') return detail.note ?? '—'
  if (row.action === 'reviewer.upsert') return `审核员 @${detail.login}（${detail.role}）`
  if (row.action === 'reviewer.remove') return `移除 @${detail.login}`
  return JSON.stringify(detail)
}

async function load() {
  loading.value = true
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
  } finally {
    loading.value = false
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

.error-text {
  color: #d03050;
  margin-bottom: 12px;
}
</style>
