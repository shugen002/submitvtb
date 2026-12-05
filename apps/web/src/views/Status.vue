<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
import type { SubmissionStatus } from '../types'
import { formatTime, shortSha, changeResultLabels } from '../format'

const route = useRoute()
const router = useRouter()

const code = ref(String(route.query.code ?? ''))
const data = ref<SubmissionStatus | null>(null)
const error = ref<string | null>(null)
const loading = ref(false)

const statusLabels: Record<SubmissionStatus['status'], string> = {
  pending: '待审核',
  approved: '已通过',
  rejected: '已驳回',
}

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
  <h1>查询提交状态</h1>

  <div class="card">
    <div class="row">
      <input v-model="code" class="mono" placeholder="ABCD-EFGH" style="max-width: 240px" @keyup.enter="check" />
      <button class="btn primary" :disabled="loading" @click="check">{{ loading ? '查询中…' : '查询' }}</button>
    </div>
  </div>

  <div v-if="error" class="error">{{ error }}</div>

  <div v-if="data" class="card">
    <div class="row between">
      <h2 style="margin: 0">提交记录</h2>
      <span class="badge" :class="data.status">{{ statusLabels[data.status] }}</span>
    </div>

    <dl class="kv" style="margin-top: 14px">
      <dt>提交时间</dt>
      <dd>{{ formatTime(data.createdAt) }}</dd>
      <dt>说明</dt>
      <dd>{{ data.note || '—' }}</dd>
      <template v-if="data.decidedAt">
        <dt>处理时间</dt>
        <dd>{{ formatTime(data.decidedAt) }}</dd>
      </template>
      <template v-if="data.decisionNote">
        <dt>审核意见</dt>
        <dd>{{ data.decisionNote }}</dd>
      </template>
      <template v-if="data.commitSha">
        <dt>提交</dt>
        <dd class="mono">{{ shortSha(data.commitSha) }}</dd>
      </template>
    </dl>

    <h3 style="margin-top: 18px">文件</h3>
    <table>
      <thead>
        <tr>
          <th>文件</th>
          <th>操作</th>
          <th>结果</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="change in data.changes" :key="change.file">
          <td class="mono">{{ change.file }}.json</td>
          <td>{{ change.action === 'put' ? '写入' : '删除' }}</td>
          <td>
            <span class="badge" :class="{ applied: change.result === 'applied', skipped: change.result === 'skipped' }">
              {{ changeResultLabels[change.result] ?? change.result }}
            </span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
