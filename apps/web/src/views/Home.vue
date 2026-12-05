<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '../api'
import { metaState } from '../composables/meta'
import type { VtbList } from '../types'

const PAGE_SIZE = 30

const query = ref('')
const page = ref(1)
const data = ref<VtbList | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)

const totalPages = computed(() => (data.value ? Math.max(1, Math.ceil(data.value.total / PAGE_SIZE)) : 1))

async function load() {
  loading.value = true
  error.value = null
  try {
    const params = new URLSearchParams({
      q: query.value,
      page: String(page.value),
      pageSize: String(PAGE_SIZE),
    })
    data.value = await api<VtbList>(`/vtbs?${params.toString()}`)
  } catch (caught) {
    error.value = (caught as Error).message
  } finally {
    loading.value = false
  }
}

let timer: number | undefined
watch(query, () => {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    page.value = 1
    void load()
  }, 280)
})

watch(page, () => void load())
onMounted(load)
</script>

<template>
  <div class="row between">
    <h1>VTuber 数据库</h1>
    <RouterLink class="btn primary" to="/new">＋ 新建条目</RouterLink>
  </div>

  <p class="muted small">
    编辑后先存进本地草稿，确认无误再一次性提交；审核员在审核台查看差异、校验结果并批准或驳回。
    批准后由服务端直接提交到 vdb 仓库，不再经过 Issue / PR。
  </p>

  <div class="card">
    <div class="field">
      <input v-model="query" type="search" placeholder="搜索名字、文件名、平台账号…（空格分隔多个关键词）" />
    </div>

    <div v-if="error" class="error">{{ error }}</div>
    <div v-else-if="loading && !data" class="muted small"><span class="spinner"></span> 加载中…</div>
    <div v-else-if="data" class="muted small">
      共 {{ data.total.toLocaleString() }} 条结果
      <template v-if="metaState.meta"> · 快照 {{ metaState.meta.stats.entries.toLocaleString() }} 条</template>
    </div>

    <div v-if="data && data.items.length" class="list">
      <div v-for="item in data.items" :key="item.file" class="list-item">
        <div class="grow">
          <RouterLink :to="`/edit/${encodeURIComponent(item.file)}`" class="mono">{{ item.name }}</RouterLink>
          <span class="muted small"> · {{ item.file }}.json</span>
          <div class="muted small ellipsis">
            <span class="badge">{{ item.type }}</span>
            <span v-if="item.bot" class="badge">bot</span>
            <span v-if="item.group" class="badge">社团 {{ item.group }}</span>
            <span>{{ item.accounts }} 个账号</span>
          </div>
        </div>
        <RouterLink class="btn sm ghost" :to="`/edit/${encodeURIComponent(item.file)}`">编辑</RouterLink>
      </div>
    </div>
    <div v-else-if="data" class="muted small">没有匹配的条目。</div>

    <div v-if="data && totalPages > 1" class="pagination">
      <button class="btn sm" :disabled="page <= 1" @click="page -= 1">上一页</button>
      <span class="muted small">{{ page }} / {{ totalPages }}</span>
      <button class="btn sm" :disabled="page >= totalPages" @click="page += 1">下一页</button>
    </div>
  </div>
</template>
