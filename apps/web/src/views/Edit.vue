<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { normalizeFilename } from '@submit-vdb/vdb'
import { api } from '../api'
import { metaState } from '../composables/meta'
import { useDrafts } from '../stores/drafts'
import type { VtbDetail, VtbFile } from '../types'

const props = defineProps<{ file?: string }>()
const router = useRouter()
const drafts = useDrafts()

const fileName = ref('')
const names = ref<[string, string][]>([['cn', '']])
const type = ref('vtuber')
const bot = ref(false)
const group = ref('')
const accounts = ref<{ platform: string; id: string }[]>([{ platform: 'bilibili', id: '' }])
const rest = ref<Record<string, unknown>>({})

const sha = ref<string | undefined>()
const original = ref<VtbFile | undefined>()
const groups = ref<string[]>([])

const loading = ref(false)
const saving = ref(false)
const error = ref<string | null>(null)

const isNew = computed(() => !props.file)
const platforms = computed(() => metaState.meta?.platforms ?? [])
const linkSyntax = computed<Record<string, string>>(() => ({
  ...(metaState.meta?.linkSyntax ?? {}),
  other: '请直接输入完整链接 {id}',
}))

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
  group.value = content.group ? String(content.group).replace(/\.json$/, '') : ''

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

  const file = props.file
  if (!file) {
    fileName.value = ''
    names.value = [['cn', '']]
    accounts.value = [{ platform: 'bilibili', id: '' }]
    type.value = 'vtuber'
    bot.value = false
    group.value = ''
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
  if (group.value.trim()) content.group = group.value.trim().replace(/\.json$/, '')
  else delete content.group

  return content
}

async function save() {
  error.value = null
  const normalized = normalizeFilename(fileName.value)
  if (!normalized.ok) {
    error.value = normalized.error
    return
  }

  const content = buildContent()
  if (!content.name || !Object.keys(content.name).length) {
    error.value = '至少填写一个名字 / at least one name is required'
    return
  }

  saving.value = true
  try {
    if (props.file && props.file !== normalized.file) {
      await drafts.put(props.file, content, { deleting: true, original: original.value, baseBlobSha: sha.value })
    }
    await drafts.put(normalized.file, content, { original: original.value, baseBlobSha: sha.value })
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
  await router.push('/drafts')
}

function addName() {
  names.value.push(['', ''])
}

function addAccount() {
  accounts.value.push({ platform: 'bilibili', id: '' })
}

function accountUrl(platform: string, id: string): string {
  const syntax = linkSyntax.value[platform]
  if (!syntax) return ''
  return syntax.replace('{id}', id || '{id}')
}

loadGroups()
onMounted(load)
watch(() => props.file, load)
</script>

<template>
  <div class="row between">
    <h1>{{ isNew ? '新建条目' : `编辑 ${props.file}` }}</h1>
    <RouterLink class="btn ghost" to="/">返回</RouterLink>
  </div>

  <div v-if="error" class="error">{{ error }}</div>
  <div v-if="loading" class="muted"><span class="spinner"></span> 读取仓库内容…</div>

  <div class="card">
    <h2>文件名</h2>
    <div class="field">
      <label>文件名（一般用名字，不用写 .json）</label>
      <div class="row">
        <input v-model="fileName" :disabled="!isNew" style="max-width: 380px" />
        <span class="muted small">.json</span>
      </div>
      <p v-if="!isNew" class="muted small">重命名会同时提交旧文件的删除。</p>
    </div>
  </div>

  <div class="card">
    <h2>名字</h2>
    <p class="muted small">语言代码如 cn / jp / en；第一个填写的语言会作为默认名。</p>
    <div v-for="(pair, index) in names" :key="`name-${index}`" class="row" style="margin-bottom: 8px">
      <input v-model="pair[0]" placeholder="语言 (cn)" style="max-width: 100px" />
      <input v-model="pair[1]" placeholder="名字" />
      <button class="btn sm danger" :disabled="names.length <= 1" @click="names.splice(index, 1)">删除</button>
    </div>
    <button class="btn sm" @click="addName">＋ 添加名字</button>
  </div>

  <div class="card">
    <h2>类型</h2>
    <div class="grid two">
      <div class="field">
        <label>记录类型</label>
        <select v-model="type">
          <option value="vtuber">虚拟主播</option>
          <option value="group">社团</option>
          <option value="fan">粉丝 / 二创</option>
          <option value="unknow">未知</option>
        </select>
      </div>
      <div class="field">
        <label>机器人</label>
        <label class="row" style="margin: 0">
          <input v-model="bot" type="checkbox" style="width: auto" />
          <span>24×7 运行的机器人</span>
        </label>
      </div>
    </div>
    <p v-if="type === 'group'" class="warnbox small">
      社团请单独建文件，社团成员各自建文件并用「所属社团」指向它，不要把成员账号写进社团文件。
    </p>
  </div>

  <div class="card">
    <h2>所属社团</h2>
    <div class="field">
      <label>社团文件名（不带 .json，无所属留空）</label>
      <input v-model="group" list="group-list" placeholder="社团" />
      <datalist id="group-list">
        <option v-for="item in groups" :key="item" :value="item" />
      </datalist>
    </div>
  </div>

  <div class="card">
    <h2>账号</h2>
    <div v-for="(account, index) in accounts" :key="`account-${index}`" class="row" style="margin-bottom: 8px">
      <select v-model="account.platform" style="max-width: 150px">
        <option v-for="platform in platforms" :key="platform" :value="platform">{{ platform }}</option>
        <option value="other">other</option>
      </select>
      <input v-model="account.id" :placeholder="account.platform === 'other' ? '完整链接' : '{id}'" />
      <button class="btn sm danger" :disabled="accounts.length <= 1" @click="accounts.splice(index, 1)">删除</button>
      <a
        v-if="account.id && accountUrl(account.platform, account.id).startsWith('http')"
        :href="accountUrl(account.platform, account.id)"
        target="_blank"
        rel="noreferrer noopener"
        class="small"
        >预览</a
      >
    </div>
    <button class="btn sm" @click="addAccount">＋ 添加账号</button>
  </div>

  <div class="card">
    <h2>数据预览</h2>
    <pre>{{ JSON.stringify(buildContent(), null, 2) }}</pre>
  </div>

  <div class="row">
    <button class="btn primary" :disabled="saving" @click="save">保存到草稿</button>
    <RouterLink class="btn" to="/drafts">去提交</RouterLink>
    <button v-if="!isNew" class="btn danger" @click="remove">标记删除</button>
  </div>
</template>
