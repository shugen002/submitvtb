<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  NAlert,
  NButton,
  NCard,
  NCheckbox,
  NCollapse,
  NCollapseItem,
  NForm,
  NFormItem,
  NInput,
  NResult,
  NSelect,
  NSpace,
  NTag,
  useDialog,
  useMessage,
} from 'naive-ui'
import { normalizeFilename } from '@submit-vdb/vdb'
import { ApiError, api } from '../api'
import { metaState } from '../composables/meta'
import { saveCase } from '../composables/cases'
import { caseStatusLabels } from '../format'
import { platformLabel, TYPE_LABELS } from '../labels'
import type { AccountConflict, SubmissionResult, ValidationIssue, VtbDetail, VtbFile } from '../types'
import Turnstile from '../components/Turnstile.vue'

const props = defineProps<{ file?: string }>()
const route = useRoute()
const router = useRouter()
const message = useMessage()
const dialog = useDialog()

const fileName = ref('')
const nameConflict = ref<string | null>(null)
const names = ref<[string, string][]>([['cn', '']])
const type = ref('vtuber')
const bot = ref(false)
const group = ref<string | null>(null)
const accounts = ref<{ platform: string; id: string }[]>([{ platform: 'bilibili', id: '' }])
const rest = ref<Record<string, unknown>>({})

const note = ref('')
const contact = ref('')
const turnstileToken = ref('')

const sha = ref<string | undefined>()
const original = ref<VtbFile | undefined>()
const groups = ref<string[]>([])

const loading = ref(false)
const submitting = ref(false)
const error = ref<string | null>(null)
const issues = ref<ValidationIssue[]>([])
const submitted = ref<SubmissionResult | null>(null)
const conflicts = ref<AccountConflict[]>([])
const extraNote = ref('')
const retryChange = ref<unknown | null>(null)
const noteRef = ref<{ focus: () => void } | null>(null)

const missingAccount = computed(
  () => type.value === 'vtuber' && !accounts.value.some((account) => account.id.trim()),
)

const isNew = computed(() => !props.file)
const title = computed(() => {
  if (!isNew.value) return `修改 ${props.file}`
  return type.value === 'group' ? '新建社团' : '新建虚拟主播'
})

const typeOptions = Object.entries(TYPE_LABELS).map(([value, label]) => ({ label, value }))

const platformOptions = computed(() =>
  (metaState.meta?.platforms ?? []).map((platform) => ({ label: platformLabel(platform), value: platform })),
)

const groupOptions = computed(() => groups.value.map((item) => ({ label: item, value: item })))

function applyContent(file: string, content: VtbFile) {
  fileName.value = file

  const nameRows: [string, string][] = []
  for (const [lang, value] of Object.entries(content.name ?? {})) {
    for (const single of [value].flat()) nameRows.push([lang, single])
  }
  names.value = nameRows.length ? nameRows : [['cn', '']]

  const accountRows: { platform: string; id: string }[] = []
  for (const [platform, value] of Object.entries(content.accounts ?? {})) {
    for (const single of [value].flat()) {
      accountRows.push({ platform, id: typeof single === 'string' ? single : String(single.id) })
    }
  }
  accounts.value = accountRows.length ? accountRows : [{ platform: 'bilibili', id: '' }]

  type.value = (content.type as string) ?? 'vtuber'
  bot.value = !!content.bot
  group.value = content.group ? String(content.group).replace(/\.json$/, '') : null

  const { name: _name, accounts: _accounts, type: _type, bot: _bot, group: _group, ...restFields } = content
  rest.value = restFields as Record<string, unknown>
}

async function loadGroups() {
  try {
    const data = await api<{ items: string[] }>('/groups')
    groups.value = data.items
  } catch {
    groups.value = []
  }
}

async function load() {
  error.value = null
  submitted.value = null
  const initialType = String(route.query.type ?? 'vtuber')
  const file = props.file

  if (!file) {
    fileName.value = ''
    names.value = [['cn', '']]
    accounts.value = [{ platform: 'bilibili', id: '' }]
    type.value = initialType === 'group' ? 'group' : 'vtuber'
    bot.value = false
    group.value = null
    rest.value = {}
    sha.value = undefined
    original.value = undefined
    return
  }

  loading.value = true
  try {
    const detail = await api<VtbDetail>(`/vtbs/${encodeURIComponent(file)}`)
    sha.value = detail.sha
    original.value = detail.content
    applyContent(detail.file, detail.content)
  } catch (caught) {
    error.value = (caught as Error).message
  } finally {
    loading.value = false
  }
}

function buildContent(): VtbFile {
  const name: Record<string, string | string[]> = {}
  for (const [lang, value] of names.value) {
    const key = lang.trim()
    if (!key) continue
    const existing = name[key]
    if (existing === undefined) name[key] = value
    else name[key] = [...[existing].flat(), value]
  }

  const accountMap: Record<string, string | string[]> = {}
  for (const { platform, id } of accounts.value) {
    if (!platform || !id.trim()) continue
    const existing = accountMap[platform]
    if (existing === undefined) accountMap[platform] = id.trim()
    else accountMap[platform] = [...[existing].flat(), id.trim()]
  }

  const content: VtbFile = { ...rest.value, name }
  if (Object.keys(accountMap).length) content.accounts = accountMap
  if (type.value !== 'vtuber') content.type = type.value
  // Groups are not "bots or humans"; the flag only applies to VTubers.
  if (bot.value && type.value !== 'group') content.bot = true
  if (group.value && type.value !== 'group') content.group = group.value.replace(/\.json$/, '')
  else delete content.group

  return content
}

function slugify(value: string): string {
  return value
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
}

/** New entries get an identifier derived from their name, unless the author set one. */
async function resolveFileName(): Promise<string> {
  const typed = fileName.value.trim()
  if (typed) return typed

  const base = names.value.map(([, value]) => value.trim()).find(Boolean) ?? '未命名'
  const slug = slugify(base) || '未命名'

  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = attempt === 0 ? slug : `${slug}-${attempt + 1}`
    try {
      const result = await api<{ exists: boolean }>(`/lookup?file=${encodeURIComponent(candidate)}`)
      if (!result.exists) return candidate
    } catch {
      return candidate
    }
  }
  return `${slug}-${Date.now().toString(36)}`
}

async function checkConflict() {
  const raw = fileName.value.trim()
  if (!raw || props.file) {
    nameConflict.value = null
    return
  }
  try {
    const result = await api<{ exists: boolean }>(`/lookup?file=${encodeURIComponent(raw)}`)
    nameConflict.value = result.exists ? '已有同名资料，提交后会直接修改那一条' : null
  } catch {
    nameConflict.value = null
  }
}

function localCheck(content: VtbFile): string | null {
  if (!Object.keys(content.name).length) return '请至少填写一个名字'
  if (type.value === 'vtuber' && !Object.keys(content.accounts ?? {}).length) {
    return '虚拟主播至少需要一个账号'
  }
  const bilibili = [content.accounts?.bilibili ?? []].flat()
  for (const id of bilibili) {
    const value = typeof id === 'string' ? id : String((id as { id?: unknown }).id ?? '')
    if (value && !/^\d+$/.test(value)) return 'Bilibili UID 必须是纯数字'
  }
  return null
}

function firstTitle(): string {
  for (const [, value] of names.value) {
    if (value.trim()) return value.trim()
  }
  return '未命名'
}

async function send(change: unknown) {
  error.value = null
  issues.value = []
  submitting.value = true
  try {
    const result = await api<SubmissionResult>('/submissions', {
      method: 'POST',
      body: JSON.stringify({
        note: note.value,
        contact: contact.value,
        extraNote: extraNote.value || undefined,
        turnstileToken: turnstileToken.value,
        change,
      }),
    })
    submitted.value = result
    conflicts.value = []
    retryChange.value = null
    saveCase({ caseNo: result.caseNo, title: firstTitle(), createdAt: result.createdAt })
    message.success(`已提交，编号 ${result.caseNo}`)
  } catch (caught) {
    if (caught instanceof ApiError) {
      error.value = caught.message
      const details = caught.details as { issues?: ValidationIssue[]; conflicts?: AccountConflict[] } | null
      issues.value = details?.issues ?? []
      conflicts.value = caught.code === 'account_conflict' ? (details?.conflicts ?? []) : []
      retryChange.value = conflicts.value.length ? change : null
    } else {
      error.value = String(caught)
    }
  } finally {
    submitting.value = false
  }
}

async function retry() {
  if (!retryChange.value) return
  await send(retryChange.value)
}

async function submit() {
  const content = buildContent()
  const problem = localCheck(content)
  if (problem) {
    error.value = problem
    return
  }

  const target = props.file ?? (await resolveFileName())
  const normalized = normalizeFilename(target)
  if (!normalized.ok) {
    error.value = normalized.error
    return
  }

  await send({ file: normalized.file, action: 'put', content, baseBlobSha: sha.value })
}

function removeEntry() {
  if (!props.file) return

  const reason = note.value.trim()
  if (reason.length < 5) {
    error.value = '移除资料必须在「说明」里写清原因（至少 5 个字），审核员会看到。'
    noteRef.value?.focus()
    return
  }

  error.value = null
  dialog.warning({
    title: '移除这条资料',
    content: `说明：${reason}\n提交后由审核确认，通过后才会从线上移除。`,
    positiveText: '提交移除',
    negativeText: '取消',
    onPositiveClick: async () => {
      await send({ file: props.file, action: 'delete', baseBlobSha: sha.value })
    },
  })
}

const preview = computed(() => JSON.stringify(buildContent(), null, 2))

loadGroups()
onMounted(load)
watch(() => props.file, load)
</script>

<template>
  <div class="head">
    <h1>{{ title }}</h1>
    <n-space>
      <n-button quaternary @click="router.push('/')">返回</n-button>
      <n-button v-if="!submitted" type="primary" :loading="submitting" :disabled="missingAccount" @click="submit">
        提交审核
      </n-button>
    </n-space>
  </div>

  <n-card v-if="submitted" :bordered="false" class="card">
    <n-result status="success" title="已提交审核" :description="`编号 ${submitted.caseNo}，审核通过后自动上线。`">
      <template #footer>
        <n-space justify="center">
          <n-button type="primary" tag="a" :href="`/status?case=${submitted.caseNo}`">查看进度</n-button>
          <n-button @click="router.push('/')">回到首页</n-button>
        </n-space>
      </template>
    </n-result>
  </n-card>

  <template v-else>
    <div v-if="error" class="error-text">{{ error }}</div>
    <n-alert v-if="issues.length" type="error" :bordered="false" class="card" title="还需要修正这些">
      <div v-for="(issue, index) in issues" :key="index" class="issue">· {{ issue.message }}</div>
    </n-alert>

    <n-alert v-if="missingAccount" type="warning" :bordered="false" class="card">
      虚拟主播至少要有一个账号，填好账号后才能提交。
    </n-alert>

    <n-card v-if="conflicts.length" :bordered="false" class="card" title="这些账号已经有提交记录">
      <p class="muted small">继续提交会被标记为重复，请在下面说明为什么仍然需要提交（至少 5 个字）。</p>
      <div v-for="conflict in conflicts" :key="`${conflict.caseNo}-${conflict.platform}-${conflict.id}`" class="conflict-row">
        <n-space align="center">
          <n-tag size="small" :bordered="false" :type="conflict.status === 'rejected' ? 'error' : conflict.status === 'observed' ? 'info' : 'warning'">
            {{ caseStatusLabels[conflict.status] }}
          </n-tag>
          <span>{{ platformLabel(conflict.platform) }} · {{ conflict.id }}</span>
          <span class="mono muted small">{{ conflict.caseNo }}</span>
        </n-space>
        <div v-if="conflict.reasons.length" class="muted small reason">理由：{{ conflict.reasons.join('；') }}</div>
        <div v-else-if="conflict.note" class="muted small reason">说明：{{ conflict.note }}</div>
      </div>
      <n-input
        v-model:value="extraNote"
        type="textarea"
        placeholder="补充说明，例如：上次提交的账号填错了，这是更正后的"
        style="margin: 12px 0"
      />
      <n-button type="primary" :disabled="extraNote.trim().length < 5" :loading="submitting" @click="retry">
        补充说明并提交
      </n-button>
    </n-card>

    <n-spin :show="loading">
      <n-card :bordered="false" class="card">
        <n-form label-placement="top" :show-require-mark="false">
          <n-form-item label="名字">
            <div class="rows">
              <div v-for="(pair, index) in names" :key="`name-${index}`" class="row">
                <n-input v-model:value="pair[0]" placeholder="语言" style="width: 96px" />
                <n-input v-model:value="pair[1]" placeholder="名字" />
                <n-button quaternary type="error" :disabled="names.length <= 1" @click="names.splice(index, 1)">
                  删除
                </n-button>
              </div>
              <n-button dashed size="small" @click="names.push(['', ''])">添加名字</n-button>
            </div>
            <template #feedback>
              <span class="muted small">语言用 cn / jp / en 这类代码；第一条会作为默认显示名。</span>
            </template>
          </n-form-item>

          <n-form-item label="类型">
            <n-select v-model:value="type" :options="typeOptions" style="max-width: 220px" />
          </n-form-item>

          <n-form-item v-if="type !== 'group'" label="机器人">
            <n-checkbox v-model:checked="bot">这是 24×7 自动运行的虚拟形象</n-checkbox>
          </n-form-item>

          <n-form-item v-if="type !== 'group'" label="所属社团">
            <n-select
              v-model:value="group"
              :options="groupOptions"
              filterable
              clearable
              placeholder="没有就留空"
            />
          </n-form-item>
        </n-form>
      </n-card>

      <n-card :bordered="false" class="card" title="账号">
        <div class="rows">
          <div v-for="(account, index) in accounts" :key="`account-${index}`" class="row">
            <n-select
              v-model:value="account.platform"
              :options="platformOptions"
              filterable
              style="width: 190px"
            />
            <n-input
              v-model:value="account.id"
              :placeholder="account.platform === 'other' ? '完整链接' : account.platform === 'bilibili' ? '纯数字 UID' : '账号 ID'"
            />
            <n-button quaternary type="error" :disabled="accounts.length <= 1" @click="accounts.splice(index, 1)">
              删除
            </n-button>
            <n-tag v-if="account.id && metaState.meta?.linkSyntax[account.platform]" size="small" :bordered="false">
              <a
                v-if="metaState.meta.linkSyntax[account.platform].replace('{id}', account.id).startsWith('http')"
                :href="metaState.meta.linkSyntax[account.platform].replace('{id}', account.id)"
                target="_blank"
                rel="noreferrer noopener"
              >
                预览
              </a>
              <span v-else class="muted">—</span>
            </n-tag>
          </div>
          <n-button dashed size="small" @click="accounts.push({ platform: 'bilibili', id: '' })">
            添加账号
          </n-button>
          <div class="muted small">
            <template v-if="type === 'group'">社团可以不填账号；</template>
            <template v-else>虚拟主播至少要有一个账号；</template>
            Bilibili 的 UID 只能是数字。
          </div>
        </div>
      </n-card>

      <n-card :bordered="false" class="card" title="提交">
        <n-form label-placement="top" :show-require-mark="false">
          <n-form-item label="说明">
            <n-input
              ref="noteRef"
              v-model:value="note"
              type="textarea"
              maxlength="2000"
              placeholder="移除资料时必填，例如：该账号已注销"
            />
            <template #feedback>
              <span class="muted small">移除资料时必填（至少 5 个字）；新增或修改时可留空。</span>
            </template>
          </n-form-item>
          <n-form-item label="联系方式（可选）">
            <n-input v-model:value="contact" maxlength="200" placeholder="邮箱 / 社交账号，方便审核时联系你" />
          </n-form-item>
          <n-form-item label="人机验证">
            <Turnstile v-if="metaState.meta" :site-key="metaState.meta.turnstileSiteKey" @token="turnstileToken = $event" />
            <span v-else class="muted small">加载中…</span>
          </n-form-item>
        </n-form>
      </n-card>

      <n-collapse :bordered="false" class="advanced">
        <n-collapse-item title="高级设置" name="advanced">
          <n-form-item v-if="isNew" label="资料标识">
            <n-input v-model:value="fileName" placeholder="留空会根据名字自动生成" @blur="checkConflict" />
            <template #feedback>
              <span v-if="nameConflict" class="warn-text">{{ nameConflict }}</span>
              <span v-else class="muted small">很少需要改。留空即可，系统会按名字自动生成。</span>
            </template>
          </n-form-item>
          <div v-else class="muted small">
            资料标识：<span class="mono">{{ file }}</span>（不可修改，一次提交只能改动这一条）
          </div>
        </n-collapse-item>

        <n-collapse-item title="原始数据" name="json">
          <pre class="code-block">{{ preview }}</pre>
        </n-collapse-item>
      </n-collapse>

      <n-space style="margin-top: 8px">
        <n-button type="primary" size="large" :loading="submitting" :disabled="missingAccount" @click="submit">
          提交审核
        </n-button>
        <n-button v-if="!isNew" size="large" quaternary type="error" @click="removeEntry">移除这条资料</n-button>
      </n-space>
    </n-spin>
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

.rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  align-items: stretch;
}

.rows > .n-button {
  align-self: flex-start;
}

.row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.advanced {
  margin-bottom: 20px;
}

.error-text {
  color: #d03050;
  margin-bottom: 12px;
}

.issue {
  font-size: 13px;
}

.conflict-row {
  padding: 8px 0;
  border-bottom: 1px solid rgba(127, 127, 127, 0.14);
}

.conflict-row:last-of-type {
  border-bottom: 0;
}

.conflict-row .reason {
  margin-top: 4px;
  padding-left: 4px;
}

.warn-text {
  color: #f0a020;
}

:deep(.n-form-item) {
  margin-bottom: 20px;
}

:deep(.n-form-item:last-child) {
  margin-bottom: 0;
}

:deep(.n-form-item-feedback-wrapper) {
  padding-top: 4px;
}
</style>
