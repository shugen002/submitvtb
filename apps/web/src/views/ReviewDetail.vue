<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ApiError, api } from '../api'
import type { ReviewDetail } from '../types'
import { changeResultLabels, formatTime, shortSha, submissionStatusLabels } from '../format'
import DiffTable from '../components/DiffTable.vue'

const props = defineProps<{ id: string }>()

const detail = ref<ReviewDetail | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const message = ref<string | null>(null)

const approveNote = ref('')
const rejectNote = ref('')
const resolutions = ref<Record<string, 'overwrite' | 'skip'>>({})
const busy = ref(false)

const conflicts = computed(() => detail.value?.changes.filter((change) => change.conflict) ?? [])
const allResolved = computed(() => conflicts.value.every((change) => !!resolutions.value[change.file]))
const errors = computed(() => (detail.value?.issues ?? []).filter((issue) => issue.severity === 'error'))
const warnings = computed(() => (detail.value?.issues ?? []).filter((issue) => issue.severity === 'warning'))

async function load() {
  loading.value = true
  error.value = null
  try {
    detail.value = await api<ReviewDetail>(`/review/submissions/${props.id}`)
    for (const change of conflicts.value) {
      if (!resolutions.value[change.file]) resolutions.value[change.file] = 'skip'
    }
  } catch (caught) {
    error.value = (caught as Error).message
  } finally {
    loading.value = false
  }
}

async function approve() {
  if (!detail.value) return
  busy.value = true
  error.value = null
  message.value = null

  try {
    const result = await api<{ commitSha: string | null; applied: string[]; skipped: { file: string }[] }>(
      `/review/submissions/${props.id}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({ resolution: resolutions.value, note: approveNote.value || undefined }),
      },
    )
    message.value = `已批准并提交：${result.applied.length} 个文件${
      result.commitSha ? `，commit ${shortSha(result.commitSha)}` : ''
    }${result.skipped.length ? `，跳过 ${result.skipped.length} 个` : ''}`
    await load()
  } catch (caught) {
    if (caught instanceof ApiError && caught.code === 'conflict') {
      error.value = `${caught.message}，请为冲突文件选择处理方式后重试。`
    } else {
      error.value = (caught as Error).message
    }
  } finally {
    busy.value = false
  }
}

async function reject() {
  if (!detail.value) return
  busy.value = true
  error.value = null
  message.value = null

  try {
    await api(`/review/submissions/${props.id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ note: rejectNote.value }),
    })
    message.value = '已驳回。'
    await load()
  } catch (caught) {
    error.value = (caught as Error).message
  } finally {
    busy.value = false
  }
}

onMounted(load)
watch(() => props.id, load)
</script>

<template>
  <div class="row between">
    <h1>审核提交</h1>
    <RouterLink class="btn ghost" to="/review">返回列表</RouterLink>
  </div>

  <div v-if="error" class="error">{{ error }}</div>
  <div v-if="message" class="notice">{{ message }}</div>
  <div v-if="loading && !detail" class="muted"><span class="spinner"></span> 加载中…</div>

  <template v-if="detail">
    <div class="card">
      <div class="row between">
        <div>
          <span class="mono" style="font-size: 17px">{{ detail.submission.codeHint }}-****</span>
          <span class="badge" :class="detail.submission.status">
            {{ submissionStatusLabels[detail.submission.status] ?? detail.submission.status }}
          </span>
        </div>
        <span class="muted small">{{ formatTime(detail.submission.createdAt) }}</span>
      </div>

      <dl class="kv" style="margin-top: 12px">
        <dt>说明</dt>
        <dd>{{ detail.submission.note || '—' }}</dd>
        <dt>联系方式</dt>
        <dd>{{ detail.submission.contact || '—' }}</dd>
        <template v-if="detail.submission.decidedAt">
          <dt>处理</dt>
          <dd>
            @{{ detail.submission.decidedBy }} · {{ formatTime(detail.submission.decidedAt) }}
            <template v-if="detail.submission.decisionNote"> · {{ detail.submission.decisionNote }}</template>
          </dd>
        </template>
        <template v-if="detail.submission.commitSha">
          <dt>commit</dt>
          <dd class="mono">{{ shortSha(detail.submission.commitSha) }}</dd>
        </template>
      </dl>
    </div>

    <div v-if="errors.length" class="card tight" style="border-color: var(--danger)">
      <h3 class="error" style="padding: 0; border: 0; background: none">校验错误（会阻止批准）</h3>
      <ul class="small">
        <li v-for="(issue, index) in errors" :key="index">{{ issue.message }}</li>
      </ul>
    </div>

    <div v-if="warnings.length" class="card tight">
      <h3>警告</h3>
      <ul class="small muted">
        <li v-for="(issue, index) in warnings" :key="index">{{ issue.message }}</li>
      </ul>
    </div>

    <div v-for="change in detail.changes" :key="change.file" class="card">
      <div class="row between">
        <div class="row" style="gap: 8px">
          <strong class="mono">{{ change.file }}.json</strong>
          <span class="badge" :class="change.action === 'delete' ? 'removed' : 'changed'">
            {{ change.action === 'delete' ? '删除' : '写入' }}
          </span>
          <span v-if="change.conflict" class="badge danger">提交后已被修改</span>
          <span v-if="change.result !== 'pending'" class="badge">{{ changeResultLabels[change.result] ?? change.result }}</span>
        </div>
      </div>

      <div v-if="change.conflict" class="warnbox" style="margin-top: 10px">
        这个文件在提交之后已经被别人改过。请选择处理方式：
        <div class="row" style="margin-top: 6px">
          <label class="row" style="margin: 0; color: var(--text)">
            <input v-model="resolutions[change.file]" type="radio" value="skip" style="width: auto" />
            跳过（保留仓库当前版本）
          </label>
          <label class="row" style="margin: 0; color: var(--text)">
            <input v-model="resolutions[change.file]" type="radio" value="overwrite" style="width: auto" />
            覆盖（以本次提交为准）
          </label>
        </div>
      </div>

      <DiffTable :diff="change.diff" style="margin-top: 10px" />
    </div>

    <div v-if="detail.submission.status === 'pending'" class="grid two">
      <div class="card">
        <h2>批准</h2>
        <p class="muted small">批准后会以服务端身份把改动提交到 git，触发仓库原有的 Actions 重新生成 JSON。</p>
        <div v-if="conflicts.length && !allResolved" class="warnbox small">还有冲突文件未选择处理方式。</div>
        <div class="field">
          <label>备注（可选）</label>
          <input v-model="approveNote" maxlength="200" />
        </div>
        <button class="btn primary" :disabled="busy || !detail.canApprove || !allResolved" @click="approve">
          批准并提交（{{ detail.changes.length }} 个文件）
        </button>
      </div>

      <div class="card">
        <h2>驳回</h2>
        <div class="field">
          <label>理由（必填，会展示给提交者）</label>
          <textarea v-model="rejectNote" maxlength="1000" />
        </div>
        <button class="btn danger" :disabled="busy || rejectNote.trim().length < 3" @click="reject">驳回</button>
      </div>
    </div>
  </template>
</template>
