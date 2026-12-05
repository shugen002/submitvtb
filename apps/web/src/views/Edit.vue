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
  NSelect,
  NSpace,
  NTag,
  useMessage,
} from 'naive-ui'
import { normalizeFilename } from '@submit-vdb/vdb'
import { api } from '../api'
import { metaState } from '../composables/meta'
import { useDrafts } from '../stores/drafts'
import { platformLabel, TYPE_LABELS } from '../labels'
import type { VtbDetail, VtbFile } from '../types'

const props = defineProps<{ file?: string }>()
const route = useRoute()
const router = useRouter()
const message = useMessage()
const drafts = useDrafts()

const fileName = ref('')
const nameConflict = ref<string | null>(null)
const names = ref<[string, string][]>([['cn', '']])
const type = ref('vtuber')
const bot = ref(false)
const group = ref<string | null>(null)
const accounts = ref<{ platform: string; id: string }[]>([{ platform: 'bilibili', id: '' }])
const rest = ref<Record<string, unknown>>({})

const sha = ref<string | undefined>()
const original = ref<VtbFile | undefined>()
const groups = ref<string[]>([])

const loading = ref(false)
const saving = ref(false)
const error = ref<string | null>(null)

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
  await drafts.ensureLoaded()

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

  const draft = drafts.state.items[file]
  if (draft) {
    applyContent(file, draft.content)
    sha.value = draft.baseBlobSha
    original.value = draft.original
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
    if (!platform || !id) continue
    const existing = accountMap[platform]
    if (existing === undefined) accountMap[platform] = id
    else accountMap[platform] = [...[existing].flat(), id]
  }

  const content: VtbFile = { ...rest.value, name }
  if (Object.keys(accountMap).length) content.accounts = accountMap
  if (type.value !== 'vtuber') content.type = type.value
  if (bot.value) content.bot = true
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
    nameConflict.value = result.exists ? '已有同名资料，保存后会直接修改那一条' : null
  } catch {
    nameConflict.value = null
  }
}

async function save() {
  error.value = null
  const target = props.file ? fileName.value.trim() || props.file : await resolveFileName()

  const normalized = normalizeFilename(target)
  if (!normalized.ok) {
    error.value = normalized.error
    return
  }

  const content = buildContent()
  if (!Object.keys(content.name).length) {
    error.value = '请至少填写一个名字'
    return
  }

  saving.value = true
  try {
    if (props.file && props.file !== normalized.file) {
      await drafts.put(props.file, content, { deleting: true, original: original.value, baseBlobSha: sha.value })
    }
    await drafts.put(normalized.file, content, { original: original.value, baseBlobSha: sha.value })
    message.success('已保存到草稿')
    await router.push('/drafts')
  } finally {
    saving.value = false
  }
}

async function remove() {
  if (!props.file) return
  await drafts.put(props.file, buildContent(), {
    deleting: true,
    original: original.value,
    baseBlobSha: sha.value,
  })
  message.success('已标记为移除，提交后生效')
  await router.push('/drafts')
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
      <n-button type="primary" :loading="saving" @click="save">保存到草稿</n-button>
    </n-space>
  </div>

  <div v-if="error" class="error-text">{{ error }}</div>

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

        <n-form-item label="机器人">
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
            :placeholder="account.platform === 'other' ? '完整链接' : '账号 ID'"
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
      </div>
    </n-card>

    <n-collapse :bordered="false" class="advanced">
      <n-collapse-item title="高级设置" name="advanced">
        <n-form-item label="资料标识">
          <n-input
            v-model:value="fileName"
            :placeholder="isNew ? '留空会根据名字自动生成' : ''"
            @blur="checkConflict"
          />
          <template #feedback>
            <span v-if="nameConflict" class="warn-text">{{ nameConflict }}</span>
            <span v-else class="muted small">
              很少需要改。改它相当于换成另一条资料；新建时留空即可。
            </span>
          </template>
        </n-form-item>
      </n-collapse-item>

      <n-collapse-item title="原始数据" name="json">
        <pre class="code-block">{{ preview }}</pre>
      </n-collapse-item>
    </n-collapse>

    <n-space style="margin-top: 8px">
      <n-button type="primary" size="large" :loading="saving" @click="save">保存到草稿</n-button>
      <n-button size="large" @click="router.push('/drafts')">去提交</n-button>
      <n-button v-if="!isNew" size="large" quaternary type="error" @click="remove">移除这条资料</n-button>
    </n-space>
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
