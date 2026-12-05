<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  NButton,
  NCard,
  NEmpty,
  NInput,
  NResult,
  NSpace,
  NTag,
  useDialog,
  useMessage,
} from 'naive-ui'
import { diffDocument } from '@submit-vdb/vdb'
import { ApiError, api } from '../api'
import { metaState } from '../composables/meta'
import { useDrafts } from '../stores/drafts'
import { splitTechnical } from '../labels'
import type { SubmissionResult, ValidationIssue } from '../types'
import DiffTable from '../components/DiffTable.vue'
import Turnstile from '../components/Turnstile.vue'

const router = useRouter()
const message = useMessage()
const dialog = useDialog()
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

const errorParts = computed(() => splitTechnical(error.value ?? ''))

function draftTitle(draft: { file: string; content: { name?: Record<string, string | string[]> } }): string {
  for (const value of Object.values(draft.content.name ?? {})) {
    const first = [value].flat()[0]
    if (first) return first
  }
  return draft.file
}

function discard(file: string) {
  dialog.warning({
    title: '丢弃草稿',
    content: `确定不再修改「${file}」吗？`,
    positiveText: '丢弃',
    negativeText: '取消',
    onPositiveClick: async () => {
      await drafts.remove(file)
      message.success('已丢弃')
    },
  })
}

async function copyCode() {
  if (!result.value) return
  try {
    await navigator.clipboard.writeText(result.value.code)
    copied.value = true
    message.success('查询码已复制')
  } catch {
    message.error('复制失败，请手动记录')
  }
}

async function submit() {
  error.value = null
  issues.value = []
  const changes = await drafts.toChanges()

  if (!changes.length) {
    error.value = '没有需要提交的改动'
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
  <div class="head">
    <h1>我的草稿</h1>
    <n-button quaternary @click="router.push('/')">继续浏览</n-button>
  </div>

  <n-card v-if="result" :bordered="false" class="card">
    <n-result status="success" title="已提交审核" description="审核通过后会直接上线，不需要你再操作。">
      <template #footer>
        <div class="code-wrap">
          <div class="muted small">查询码（只显示这一次，请保存）</div>
          <div class="code">{{ result.code }}</div>
          <n-space justify="center">
            <n-button @click="copyCode">{{ copied ? '已复制' : '复制查询码' }}</n-button>
            <n-button type="primary" tag="a" :href="`/status?code=${result.code}`">查看进度</n-button>
          </n-space>
        </div>
      </template>
    </n-result>
  </n-card>

  <template v-else>
    <n-card v-if="error" :bordered="false" class="card">
      <div class="error-text">{{ errorParts.text }}</div>
      <details v-if="errorParts.detail" class="tech">
        <summary>技术细节</summary>
        <div class="mono small">{{ errorParts.detail }}</div>
      </details>
      <div v-if="issues.length" class="issues">
        <div v-for="(issue, index) in issues" :key="index" class="issue">· {{ issue.message }}</div>
      </div>
    </n-card>

    <n-card v-if="!items.length" :bordered="false" class="card">
      <n-empty description="还没有草稿">
        <template #extra>
          <n-space>
            <n-button type="primary" @click="router.push('/new?type=vtuber')">新建虚拟主播</n-button>
            <n-button @click="router.push('/new?type=group')">新建社团</n-button>
          </n-space>
        </template>
      </n-empty>
    </n-card>

    <n-card v-for="{ draft, diff } in items" :key="draft.file" :bordered="false" class="card">
      <template #header>
        <div class="draft-head">
          <span>{{ draftTitle(draft) }}</span>
          <n-tag v-if="draft.deleting" type="error" size="small" :bordered="false">移除</n-tag>
          <n-tag v-else-if="!draft.original" type="success" size="small" :bordered="false">新增</n-tag>
          <n-tag v-else type="warning" size="small" :bordered="false">修改</n-tag>
        </div>
      </template>
      <template #header-extra>
        <n-space>
          <n-button size="small" tertiary @click="router.push(`/edit/${encodeURIComponent(draft.file)}`)">继续修改</n-button>
          <n-button size="small" tertiary type="error" @click="discard(draft.file)">丢弃</n-button>
        </n-space>
      </template>
      <DiffTable :diff="diff" />
    </n-card>

    <n-card v-if="items.length" :bordered="false" class="card" title="提交审核">
      <div class="form">
        <div class="field">
          <div class="label">说明（可选）</div>
          <n-input v-model:value="note" type="textarea" maxlength="2000" placeholder="例如：补充了 bilibili 直播间账号" />
        </div>
        <div class="field">
          <div class="label">联系方式（可选）</div>
          <n-input v-model:value="contact" maxlength="200" placeholder="邮箱 / 社交账号，方便审核时联系你" />
        </div>
        <div class="field">
          <div class="label">人机验证</div>
          <Turnstile v-if="metaState.meta" :site-key="metaState.meta.turnstileSiteKey" @token="token = $event" />
          <div v-else class="muted small">加载中…</div>
        </div>
      </div>
      <n-space justify="end">
        <n-button type="primary" size="large" :loading="submitting" @click="submit">
          提交 {{ items.length }} 项修改
        </n-button>
      </n-space>    </n-card>
  </template>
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

.draft-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.code-wrap {
  text-align: center;
}

.code {
  font-size: 28px;
  letter-spacing: 0.14em;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  margin: 6px 0 16px;
}

.form {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-bottom: 18px;
}

.label {
  font-size: 13px;
  opacity: 0.6;
  margin-bottom: 6px;
}

.error-text {
  color: #d03050;
  white-space: pre-wrap;
}

.issue {
  font-size: 13px;
  opacity: 0.75;
  margin-top: 6px;
}
</style>
