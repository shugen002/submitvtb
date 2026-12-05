<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  NAlert,
  NButton,
  NCard,
  NCollapse,
  NCollapseItem,
  NDescriptions,
  NDescriptionsItem,
  NInput,
  NRadioButton,
  NRadioGroup,
  NSpace,
  NSpin,
  NTag,
  useMessage,
} from 'naive-ui'
import { ApiError, api } from '../api'
import { splitTechnical } from '../labels'
import type { ReviewDetail } from '../types'
import { changeResultLabels, formatTime, submissionStatusLabels } from '../format'
import DiffTable from '../components/DiffTable.vue'

const props = defineProps<{ id: string }>()
const router = useRouter()
const message = useMessage()

const detail = ref<ReviewDetail | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const busy = ref(false)

const approveNote = ref('')
const rejectNote = ref('')
const resolutions = ref<Record<string, 'overwrite' | 'skip'>>({})

const conflicts = computed(() => detail.value?.changes.filter((change) => change.conflict) ?? [])
const allResolved = computed(() => conflicts.value.every((change) => !!resolutions.value[change.file]))
const errors = computed(() => (detail.value?.issues ?? []).filter((issue) => issue.severity === 'error'))
const warnings = computed(() => (detail.value?.issues ?? []).filter((issue) => issue.severity === 'warning'))

const statusType: Record<string, 'warning' | 'success' | 'error'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'error',
}

function changeTitle(change: ReviewDetail['changes'][number]): string {
  for (const value of Object.values(change.content?.name ?? {})) {
    const first = [value].flat()[0]
    if (first) return first
  }
  return change.file
}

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
  try {
    const result = await api<{ applied: string[]; skipped: { file: string }[] }>(
      `/review/submissions/${props.id}/approve`,
      { method: 'POST', body: JSON.stringify({ resolution: resolutions.value, note: approveNote.value || undefined }) },
    )
    message.success(`已通过：${result.applied.length} 项修改上线${result.skipped.length ? `，跳过 ${result.skipped.length} 项` : ''}`)
    await load()
  } catch (caught) {
    if (caught instanceof ApiError && caught.code === 'conflict') {
      message.error('有资料在你审核前被改过，请先选择处理方式')
    } else {
      message.error((caught as Error).message)
    }
  } finally {
    busy.value = false
  }
}

async function reject() {
  if (!detail.value) return
  busy.value = true
  error.value = null
  try {
    await api(`/review/submissions/${props.id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ note: rejectNote.value }),
    })
    message.success('已驳回')
    await load()
  } catch (caught) {
    message.error((caught as Error).message)
  } finally {
    busy.value = false
  }
}

onMounted(load)
watch(() => props.id, load)
</script>

<template>
  <div class="head">
    <h1>审核</h1>
    <n-button quaternary @click="router.push('/review')">返回列表</n-button>
  </div>

  <div v-if="error" class="error-text">{{ splitTechnical(error).text }}</div>
  <details v-if="error && splitTechnical(error).detail" class="tech">
    <summary>技术细节</summary>
    <div class="mono small">{{ splitTechnical(error).detail }}</div>
  </details>
  <n-spin :show="loading && !detail">
    <template v-if="detail">
      <n-card :bordered="false" class="card">
        <n-descriptions :column="3" label-placement="left" bordered size="small">
          <n-descriptions-item label="编号">
            <span class="mono">{{ detail.submission.codeHint }}-****</span>
          </n-descriptions-item>
          <n-descriptions-item label="状态">
            <n-tag :type="statusType[detail.submission.status]" size="small" :bordered="false">
              {{ submissionStatusLabels[detail.submission.status] }}
            </n-tag>
          </n-descriptions-item>
          <n-descriptions-item label="提交时间">{{ formatTime(detail.submission.createdAt) }}</n-descriptions-item>
          <n-descriptions-item label="说明" :span="3">{{ detail.submission.note || '—' }}</n-descriptions-item>
          <n-descriptions-item label="联系方式" :span="3">{{ detail.submission.contact || '—' }}</n-descriptions-item>
          <n-descriptions-item v-if="detail.submission.decidedBy" label="处理人" :span="3">
            @{{ detail.submission.decidedBy }} · {{ formatTime(detail.submission.decidedAt) }}
            <template v-if="detail.submission.decisionNote"> · {{ detail.submission.decisionNote }}</template>
          </n-descriptions-item>
        </n-descriptions>
      </n-card>

      <n-alert v-if="errors.length" type="error" :bordered="false" class="card" title="这些资料无法通过校验">
        <div v-for="(issue, index) in errors" :key="index" class="issue">· {{ issue.message }}</div>
      </n-alert>

      <n-collapse v-if="warnings.length" :bordered="false" class="card">
        <n-collapse-item :title="`${warnings.length} 条提醒`" name="warn">
          <div v-for="(issue, index) in warnings" :key="index" class="issue muted">· {{ issue.message }}</div>
        </n-collapse-item>
      </n-collapse>

      <n-card v-for="change in detail.changes" :key="change.file" :bordered="false" class="card">
        <template #header>
          <n-space align="center">
            <span class="mono">{{ changeTitle(change) }}</span>
            <n-tag
              size="small"
              :bordered="false"
              :type="change.action === 'delete' ? 'error' : change.existed ? 'warning' : 'success'"
            >
              {{ change.action === 'delete' ? '移除' : change.existed ? '修改' : '新增' }}
            </n-tag>
            <n-tag v-if="change.conflict" size="small" :bordered="false" type="error">提交后已被修改</n-tag>
            <n-tag v-if="change.result !== 'pending'" size="small" :bordered="false">
              {{ changeResultLabels[change.result] ?? change.result }}
            </n-tag>
          </n-space>
        </template>

        <div v-if="change.conflict" class="conflict">
          <div class="conflict-title">这条资料在你审核之前被改过了，选择保留哪一版：</div>
          <n-radio-group v-model:value="resolutions[change.file]">
            <n-radio-button value="skip">保留线上版本</n-radio-button>
            <n-radio-button value="overwrite">使用本次提交</n-radio-button>
          </n-radio-group>
        </div>

        <DiffTable :diff="change.diff" />
      </n-card>

      <div v-if="detail.submission.status === 'pending'" class="actions">
        <n-card :bordered="false" class="card">
          <template #header>通过</template>
          <p class="muted small">通过后立刻上线，提交者可以用查询码看到结果。</p>
          <div v-if="conflicts.length && !allResolved" class="muted small warn">还有冲突项未选择处理方式。</div>
          <n-input v-model:value="approveNote" placeholder="备注（可选）" style="margin: 12px 0" />
          <n-button type="primary" :disabled="busy || !detail.canApprove || !allResolved" @click="approve">
            通过并上线（{{ detail.changes.length }} 项）
          </n-button>
        </n-card>

        <n-card :bordered="false" class="card">
          <template #header>驳回</template>
          <p class="muted small">理由会展示给提交者。</p>
          <n-input
            v-model:value="rejectNote"
            type="textarea"
            placeholder="例如：信息不足，请补充 bilibili 账号"
            style="margin: 12px 0"
          />
          <n-button type="error" secondary :disabled="busy || rejectNote.trim().length < 3" @click="reject">
            驳回
          </n-button>
        </n-card>
      </div>
    </template>
  </n-spin>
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

.actions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 16px;
}

.issue {
  font-size: 13px;
}

.conflict {
  margin-bottom: 14px;
  padding: 12px;
  border-radius: 8px;
  background: rgba(208, 48, 80, 0.08);
}

.conflict-title {
  font-size: 13px;
  margin-bottom: 8px;
  opacity: 0.8;
}

.warn {
  margin-bottom: 8px;
}

.error-text {
  color: #d03050;
  margin-bottom: 12px;
}
</style>
