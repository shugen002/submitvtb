<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '../api'
import type { ReviewItem } from '../types'
import { formatTime, relativeTime, submissionStatusLabels } from '../format'

type Tab = 'pending' | 'approved' | 'rejected' | 'all'

const tabs: { key: Tab; label: string }[] = [
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已通过' },
  { key: 'rejected', label: '已驳回' },
  { key: 'all', label: '全部' },
]

const status = ref<Tab>('pending')
const page = ref(1)
const pageSize = 20
const data = ref<{ total: number; items: ReviewItem[] } | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)

async function load() {
  loading.value = true
  error.value = null
  try {
    data.value = await api<{ total: number; items: ReviewItem[] }>(
      `/review/submissions?status=${status.value}&page=${page.value}&pageSize=${pageSize}`,
    )
  } catch (caught) {
    error.value = (caught as Error).message
  } finally {
    loading.value = false
  }
}

function switchTab(tab: Tab) {
  if (status.value === tab) return
  status.value = tab
  page.value = 1
  void load()
}

watch(page, load)
onMounted(load)
</script>

<template>
  <div class="row between">
    <h1>审核台</h1>
    <button class="btn sm" :disabled="loading" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
  </div>

  <div class="tabs">
    <button v-for="tab in tabs" :key="tab.key" :class="{ active: status === tab.key }" @click="switchTab(tab.key)">
      {{ tab.label }}
    </button>
  </div>

  <div v-if="error" class="error">{{ error }}</div>

  <div v-if="data && !data.items.length" class="card muted">
    {{ status === 'pending' ? '没有待审核的提交。' : '没有记录。' }}
  </div>

  <div v-if="data && data.items.length" class="card">
    <div class="list">
      <RouterLink v-for="item in data.items" :key="item.id" :to="`/review/${item.id}`" class="list-item">
        <div class="grow">
          <div class="row" style="gap: 8px">
            <span class="mono">{{ item.codeHint }}-****</span>
            <span class="badge" :class="item.status">{{ submissionStatusLabels[item.status] ?? item.status }}</span>
            <span class="muted small">{{ item.changeCount }} 个文件</span>
            <span class="muted small" :title="formatTime(item.createdAt)">{{ relativeTime(item.createdAt) }}</span>
          </div>
          <div class="muted small ellipsis">
            {{ item.note || '（无说明）' }}
            <template v-if="item.contact"> · 联系：{{ item.contact }}</template>
          </div>
        </div>
        <span class="muted small" v-if="item.decidedBy">@{{ item.decidedBy }}</span>
      </RouterLink>
    </div>
  </div>

  <div v-if="data && data.total > pageSize" class="pagination">
    <button class="btn sm" :disabled="page <= 1" @click="page -= 1">上一页</button>
    <span class="muted small">{{ page }} / {{ Math.ceil(data.total / pageSize) }}</span>
    <button class="btn sm" :disabled="page >= Math.ceil(data.total / pageSize)" @click="page += 1">下一页</button>
  </div>
</template>
