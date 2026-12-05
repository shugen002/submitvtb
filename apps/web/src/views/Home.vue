<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  NButton,
  NCard,
  NEmpty,
  NInput,
  NPagination,
  NSpin,
  NTag,
} from 'naive-ui'
import { api } from '../api'
import type { VtbList } from '../types'

const router = useRouter()
const PAGE_SIZE = 20

const query = ref('')
const page = ref(1)
const data = ref<VtbList | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)

const pageCount = computed(() => (data.value ? Math.max(1, Math.ceil(data.value.total / PAGE_SIZE)) : 1))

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
  }, 260)
})

watch(page, () => void load())
onMounted(load)

function open(file: string) {
  router.push(`/edit/${encodeURIComponent(file)}`)
}
</script>

<template>
  <section class="hero">
    <h1>VTuber 数据库</h1>
    <p>收录虚拟主播与所属社团的资料。编辑后提交，审核通过即上线。</p>
    <div class="hero-actions">
      <n-button type="primary" size="large" @click="router.push('/new?type=vtuber')">新建虚拟主播</n-button>
      <n-button size="large" @click="router.push('/new?type=group')">新建社团</n-button>
    </div>
  </section>

  <n-card :bordered="false" class="panel">
    <n-input v-model:value="query" placeholder="搜索名字、文件名、平台账号…" clearable>
      <template #prefix>
        <span class="muted" style="font-size: 13px">搜索</span>
      </template>
    </n-input>

    <div class="list-head">
      <span class="muted small" v-if="data">共 {{ data.total.toLocaleString() }} 条</span>
      <span class="muted small" v-else>&nbsp;</span>
      <span v-if="loading" class="muted small">加载中…</span>
    </div>

    <n-spin :show="loading && !data">
      <div v-if="error" class="error-text">{{ error }}</div>

      <div v-else-if="data && data.items.length" class="entries">
        <div v-for="item in data.items" :key="item.file" class="entry">
          <div class="entry-main">
            <div class="entry-name">{{ item.name }}</div>
            <div class="entry-sub">
              <span class="mono">{{ item.file }}.json</span>
              <n-tag size="small" :bordered="false">{{ item.type }}</n-tag>
              <span v-if="item.bot" class="muted">机器人</span>
              <span class="muted">{{ item.accounts }} 个账号</span>
              <span v-if="item.group" class="muted">社团 {{ item.group }}</span>
            </div>
          </div>
          <n-button size="small" tertiary @click="open(item.file)">编辑</n-button>
        </div>
      </div>

      <n-empty v-else-if="data" description="没有匹配的资料" style="padding: 32px 0" />
    </n-spin>

    <div class="list-foot" v-if="pageCount > 1">
      <n-pagination v-model:page="page" :page-count="pageCount" :page-slot="7" />
    </div>
  </n-card>
</template>

<style scoped>
.panel {
  border-radius: 12px;
}

.list-head {
  display: flex;
  justify-content: space-between;
  padding: 12px 4px 4px;
}

.entries {
  display: flex;
  flex-direction: column;
}

.entry {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 4px;
  border-bottom: 1px solid rgba(127, 127, 127, 0.16);
}

.entry:last-child {
  border-bottom: 0;
}

.entry-main {
  flex: 1;
  min-width: 0;
}

.entry-sub {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  opacity: 0.6;
  font-size: 12.5px;
}

.list-foot {
  display: flex;
  justify-content: center;
  padding-top: 16px;
}

.error-text {
  padding: 16px 4px;
  color: #d03050;
}
</style>
