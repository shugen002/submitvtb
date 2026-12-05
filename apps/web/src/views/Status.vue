<script setup lang="ts">
import { h, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  NButton,
  NCard,
  NDataTable,
  NDescriptions,
  NDescriptionsItem,
  NInput,
  NSpace,
  NTag,
  type DataTableColumns,
} from 'naive-ui'
import { api } from '../api'
import type { SubmissionStatus } from '../types'
import { changeResultLabels, formatTime, submissionStatusLabels } from '../format'

const route = useRoute()
const router = useRouter()

const code = ref(String(route.query.code ?? ''))
const data = ref<SubmissionStatus | null>(null)
const error = ref<string | null>(null)
const loading = ref(false)

const statusType: Record<string, 'default' | 'success' | 'error' | 'warning'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'error',
}

const columns: DataTableColumns<SubmissionStatus['changes'][number]> = [
  { title: '资料', key: 'file', render: (row) => `${row.file}.json` },
  { title: '操作', key: 'action', render: (row) => (row.action === 'put' ? '新增或修改' : '移除') },
  {
    title: '结果',
    key: 'result',
    render: (row) =>
      h(
        NTag,
        {
          size: 'small',
          bordered: false,
          type: row.result === 'applied' ? 'success' : row.result === 'skipped' ? 'default' : 'warning',
        },
        { default: () => changeResultLabels[row.result] ?? row.result },
      ),
  },
]

async function check() {
  error.value = null
  data.value = null
  if (!code.value.trim()) {
    error.value = '请输入查询码'
    return
  }

  loading.value = true
  try {
    data.value = await api<SubmissionStatus>(`/submissions/status?code=${encodeURIComponent(code.value.trim())}`)
    await router.replace({ query: { code: code.value.trim() } })
  } catch (caught) {
    error.value = (caught as Error).message
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  if (code.value) void check()
})
</script>

<template>
  <div class="head">
    <h1>查询进度</h1>
  </div>

  <n-card :bordered="false" class="card">
    <n-space>
      <n-input
        v-model:value="code"
        placeholder="ABCD-EFGH"
        class="mono"
        style="width: 220px"
        @keyup.enter="check"
      />
      <n-button type="primary" :loading="loading" @click="check">查询</n-button>
    </n-space>
    <div v-if="error" class="error-text">{{ error }}</div>
  </n-card>

  <n-card v-if="data" :bordered="false" class="card" title="提交记录">
    <n-descriptions :column="2" label-placement="left" bordered size="small">
      <n-descriptions-item label="状态">
        <n-tag :type="statusType[data.status]" size="small" :bordered="false">
          {{ submissionStatusLabels[data.status] ?? data.status }}
        </n-tag>
      </n-descriptions-item>
      <n-descriptions-item label="提交时间">{{ formatTime(data.createdAt) }}</n-descriptions-item>
      <n-descriptions-item label="说明" :span="2">{{ data.note || '—' }}</n-descriptions-item>
      <n-descriptions-item v-if="data.decidedAt" label="处理时间">{{ formatTime(data.decidedAt) }}</n-descriptions-item>
      <n-descriptions-item v-if="data.decisionNote" label="审核意见">{{ data.decisionNote }}</n-descriptions-item>
    </n-descriptions>

    <div class="section-title">涉及的资料</div>
    <n-data-table :columns="columns" :data="data.changes" :bordered="false" :single-line="false" :pagination="false" size="small" />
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
  margin-bottom: 16px;
}

.error-text {
  color: #d03050;
  margin-top: 10px;
}

.section-title {
  margin: 20px 0 10px;
  font-size: 13px;
  opacity: 0.6;
}
</style>
