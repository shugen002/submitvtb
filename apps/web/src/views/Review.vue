<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { NButton, NCard, NEmpty, NPagination, NSpin, NTab, NTabs, NTag } from 'naive-ui'
import { api } from '../api'
import type { ReviewItem } from '../types'
import { formatTime, relativeTime, submissionStatusLabels } from '../format'

type Tab = 'pending' | 'observed' | 'approved' | 'rejected' | 'all'

const tab = ref<Tab>('pending')
const page = ref(1)
const pageSize = 15
const data = ref<{ total: number; items: ReviewItem[] } | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)

const pageCount = computed(() => (data.value ? Math.max(1, Math.ceil(data.value.total / pageSize)) : 1))

const statusType: Record<string, 'warning' | 'success' | 'error' | 'info'> = {
  pending: 'warning',
  observed: 'info',
  approved: 'success',
  rejected: 'error',
}

async function load() {
  loading.value = true
  error.value = null
  try {
    data.value = await api<{ total: number; items: ReviewItem[] }>(
      `/review/submissions?status=${tab.value}&page=${page.value}&pageSize=${pageSize}`,
    )
  } catch (caught) {
    error.value = (caught as Error).message
  } finally {
    loading.value = false
  }
}

function onTab(value: Tab) {
  tab.value = value
  page.value = 1
  void load()
}

onMounted(load)
</script>

<template>
  <div class="head">
    <h1>审核台</h1>
    <n-button quaternary :loading="loading" @click="load">刷新</n-button>
  </div>

  <n-tabs :value="tab" type="line" @update:value="(value) => onTab(value as Tab)">
    <n-tab name="pending" tab="待审核" />
    <n-tab name="observed" tab="观察中" />
    <n-tab name="approved" tab="已通过" />
    <n-tab name="rejected" tab="已驳回" />
    <n-tab name="all" tab="全部" />
  </n-tabs>

  <div v-if="error" class="error-text">{{ error }}</div>

  <n-card :bordered="false" class="card">
    <n-spin :show="loading">
      <div v-if="data && data.items.length" class="rows">
        <RouterLink v-for="item in data.items" :key="item.id" :to="`/review/${item.id}`" class="row">
          <div class="main">
            <div class="line">
              <span class="mono">{{ item.caseNo }}</span>
              <n-tag :type="statusType[item.status]" size="small" :bordered="false">
                {{ submissionStatusLabels[item.status] }}
              </n-tag>
              <span class="muted small">{{ item.changeCount }} 项</span>
              <span class="muted small" :title="formatTime(item.createdAt)">{{ relativeTime(item.createdAt) }}</span>
            </div>
            <div class="muted small note">
              {{ item.note || '（提交者没有填写说明）' }}
              <span v-if="item.contact"> · 联系：{{ item.contact }}</span>
            </div>
          </div>
          <span v-if="item.decidedBy" class="muted small">@{{ item.decidedBy }}</span>
        </RouterLink>
      </div>
      <n-empty
        v-else-if="data"
        :description="tab === 'pending' ? '没有待审核的提交' : '没有记录'"
        style="padding: 28px 0"
      />
    </n-spin>

    <div v-if="pageCount > 1" class="pager">
      <n-pagination v-model:page="page" :page-count="pageCount" @update:page="load" />
    </div>
  </n-card>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.head h1 {
  font-size: 22px;
  margin: 0;
}

.card {
  border-radius: 12px;
}

.rows {
  display: flex;
  flex-direction: column;
}

.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 6px;
  border-bottom: 1px solid rgba(127, 127, 127, 0.16);
  color: inherit;
}

.row:last-child {
  border-bottom: 0;
}

.row:hover {
  background: rgba(91, 140, 255, 0.07);
  text-decoration: none;
}

.main {
  flex: 1;
  min-width: 0;
}

.line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.note {
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pager {
  display: flex;
  justify-content: center;
  padding-top: 14px;
}

.error-text {
  color: #d03050;
  margin: 10px 0;
}
</style>
