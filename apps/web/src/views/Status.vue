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
import { forgetCase, listCases, saveCase, type SavedCase } from '../composables/cases'
import type { CaseStatus, SubmissionStatus } from '../types'
import { changeResultLabels, caseStatusLabels, caseStatusTypes, formatTime } from '../format'

const route = useRoute()
const router = useRouter()

const caseNo = ref(String(route.query.case ?? ''))
const data = ref<SubmissionStatus | null>(null)
const error = ref<string | null>(null)
const loading = ref(false)
const saved = ref<SavedCase[]>(listCases())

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
  const value = caseNo.value.trim().toUpperCase()
  if (!value) {
    error.value = '请输入编号'
    return
  }

  loading.value = true
  try {
    data.value = await api<SubmissionStatus>(`/submissions/status?case=${encodeURIComponent(value)}`)
    await router.replace({ query: { case: data.value.caseNo } })

    if (!saved.value.some((item) => item.caseNo === data.value?.caseNo)) {
      saveCase({ caseNo: data.value.caseNo, title: data.value.note || '提交', createdAt: data.value.createdAt })
      saved.value = listCases()
    }
  } catch (caught) {
    error.value = (caught as Error).message
  } finally {
    loading.value = false
  }
}

function pick(item: SavedCase) {
  caseNo.value = item.caseNo
  void check()
}

function drop(item: SavedCase) {
  forgetCase(item.caseNo)
  saved.value = listCases()
}

function statusType(status: CaseStatus) {
  return caseStatusTypes[status] ?? 'default'
}

onMounted(() => {
  if (caseNo.value) void check()
})
</script>

<template>
  <div class="head">
    <h1>查询进度</h1>
  </div>

  <n-card :bordered="false" class="card">
    <n-space>
      <n-input
        v-model:value="caseNo"
        placeholder="C-261206-4F2A"
        class="mono"
        style="width: 240px"
        @keyup.enter="check"
      />
      <n-button type="primary" :loading="loading" @click="check">查询</n-button>
    </n-space>
    <div v-if="error" class="error-text">{{ error }}</div>
  </n-card>

  <n-card v-if="saved.length" :bordered="false" class="card" title="本机提交记录">
    <p class="muted small">这台浏览器提交过的编号，只存在本地。</p>
    <div v-for="item in saved" :key="item.caseNo" class="case-row">
      <a href="#" class="mono" @click.prevent="pick(item)">{{ item.caseNo }}</a>
      <span class="muted small grow">{{ item.title }}</span>
      <span class="muted small">{{ formatTime(item.createdAt) }}</span>
      <n-button size="tiny" quaternary @click="drop(item)">移除</n-button>
    </div>
  </n-card>

  <n-card v-if="data" :bordered="false" class="card" :title="data.caseNo">
    <n-descriptions :column="2" label-placement="left" bordered size="small">
      <n-descriptions-item label="状态">
        <n-tag :type="statusType(data.status)" size="small" :bordered="false">
          {{ caseStatusLabels[data.status] ?? data.status }}
        </n-tag>
      </n-descriptions-item>
      <n-descriptions-item label="提交时间">{{ formatTime(data.createdAt) }}</n-descriptions-item>
      <n-descriptions-item label="说明" :span="2">{{ data.note || '—' }}</n-descriptions-item>
      <n-descriptions-item v-if="data.decidedAt" label="处理时间">{{ formatTime(data.decidedAt) }}</n-descriptions-item>
      <n-descriptions-item v-if="data.decisionReasons.length" label="审核意见">
        <n-space>
          <n-tag v-for="reason in data.decisionReasons" :key="reason" size="small" :bordered="false">
            {{ reason }}
          </n-tag>
        </n-space>
      </n-descriptions-item>
      <n-descriptions-item v-if="data.decisionNote" label="补充说明" :span="2">
        {{ data.decisionNote }}
      </n-descriptions-item>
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

.case-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid rgba(127, 127, 127, 0.14);
}

.case-row:last-child {
  border-bottom: 0;
}

.case-row .grow {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
