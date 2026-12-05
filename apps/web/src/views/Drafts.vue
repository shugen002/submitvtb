<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { diffDocument } from '@submit-vdb/vdb'
import { ApiError, api } from '../api'
import { metaState } from '../composables/meta'
import { useDrafts } from '../stores/drafts'
import type { SubmissionResult, ValidationIssue } from '../types'
import { formatTime } from '../format'
import DiffTable from '../components/DiffTable.vue'
import Turnstile from '../components/Turnstile.vue'

const drafts = useDrafts()

const items = computed(() =>
  drafts.items.value.map((draft) => ({
    draft,
    diff: diffDocument(draft.original, draft.deleting ? undefined : draft.content),
  })),
)

const note = ref('')
const contact = ref('')
const token = ref('')

const submitting = ref(false)
const error = ref<string | null>(null)
const issues = ref<ValidationIssue[]>([])
const result = ref<SubmissionResult | null>(null)
const copied = ref(false)

async function removeDraft(file: string) {
  await drafts.remove(file)
}

async function copyCode() {
  if (!result.value) return
  try {
    await navigator.clipboard.writeText(result.value.code)
    copied.value = true
  } catch {
    copied.value = false
  }
}

async function submit() {
  error.value = null
  issues.value = []
  const changes = await drafts.toChanges()

  if (!changes.length) {
    error.value = '没有需要提交的改动 / nothing to submit'
    return
  }

  submitting.value = true
  try {
    result.value = await api<SubmissionResult>('/submissions', {
      method: 'POST',
      body: JSON.stringify({
        changes,
        note: note.value,
        contact: contact.value,
        turnstileToken: token.value,
      }),
    })
    await drafts.clear()
    await copyCode()
  } catch (caught) {
    if (caught instanceof ApiError) {
      error.value = caught.message
      const details = caught.details as { issues?: ValidationIssue[] } | null
      issues.value = details?.issues ?? []
    } else {
      error.value = String(caught)
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <h1>待提交的改动</h1>

  <div v-if="result" class="card">
    <div class="notice">提交成功，已进入审核队列。</div>
    <p>查询码（只显示这一次，请自行保存）：</p>
    <p class="mono" style="font-size: 22px; letter-spacing: 0.12em">{{ result.code }}</p>
    <div class="row">
      <button class="btn" @click="copyCode">{{ copied ? '已复制' : '复制查询码' }}</button>
      <RouterLink class="btn" :to="`/status?code=${result.code}`">查看状态</RouterLink>
      <RouterLink class="btn ghost" to="/">继续浏览</RouterLink>
    </div>
    <p v-if="result.warnings.length" class="small muted">
      有 {{ result.warnings.length }} 条非阻断警告，审核员会看到同样的内容。
    </p>
  </div>

  <div v-if="error" class="error">{{ error }}</div>
  <div v-if="issues.length" class="card tight">
    <h3>校验未通过</h3>
    <ul class="small">
      <li v-for="(issue, index) in issues" :key="index" :class="{ muted: issue.severity === 'warning' }">
        {{ issue.message }}
      </li>
    </ul>
  </div>

  <div v-if="!items.length && !result" class="card">
    <p class="muted">草稿是空的。去 <RouterLink to="/">浏览</RouterLink> 或 <RouterLink to="/new">新建</RouterLink> 一个条目。</p>
  </div>

  <template v-if="items.length">
    <div v-for="{ draft, diff } in items" :key="draft.file" class="card">
      <div class="row between">
        <div>
          <strong>{{ draft.file }}.json</strong>
          <span v-if="draft.deleting" class="badge removed">删除</span>
          <span v-else-if="!draft.original" class="badge added">新增</span>
          <span v-else class="badge changed">修改</span>
          <span class="muted small"> · {{ formatTime(draft.updatedAt) }}</span>
        </div>
        <div class="row">
          <RouterLink class="btn sm ghost" :to="`/edit/${encodeURIComponent(draft.file)}`">继续编辑</RouterLink>
          <button class="btn sm danger" @click="removeDraft(draft.file)">丢弃</button>
        </div>
      </div>
      <DiffTable :diff="diff" />
    </div>

    <div class="card">
      <h2>提交</h2>
      <div class="field">
        <label>说明（可选，审核员可见）</label>
        <textarea v-model="note" maxlength="2000" placeholder="例如：补充了 bilibili 直播间账号" />
      </div>
      <div class="field">
        <label>联系方式（可选，方便审核员联系你）</label>
        <input v-model="contact" maxlength="200" placeholder="邮箱 / 社交账号" />
      </div>
      <div class="field">
        <label>人机验证</label>
        <Turnstile v-if="metaState.meta" :site-key="metaState.meta.turnstileSiteKey" @token="token = $event" />
        <p v-else class="muted small">正在加载验证组件…</p>
      </div>
      <button class="btn primary" :disabled="submitting" @click="submit">
        <span v-if="submitting" class="spinner"></span>
        {{ submitting ? '提交中…' : `提交 ${items.length} 个文件` }}
      </button>
    </div>
  </template>
</template>
