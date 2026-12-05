<script setup lang="ts">
import { h } from 'vue'
import { NDataTable, NTag, type DataTableColumns } from 'naive-ui'
import type { FieldDiff } from '../types'

defineProps<{ diff: FieldDiff[] }>()

const kindLabel: Record<FieldDiff['kind'], string> = {
  added: '新增',
  removed: '删除',
  changed: '修改',
}

const kindType: Record<FieldDiff['kind'], 'success' | 'error' | 'warning'> = {
  added: 'success',
  removed: 'error',
  changed: 'warning',
}

function format(value: unknown): string {
  if (value === undefined) return '—'
  if (value === null) return 'null'
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}

const columns: DataTableColumns<FieldDiff> = [
  { title: '字段', key: 'path', width: 190, ellipsis: { tooltip: true } },
  {
    title: '变更',
    key: 'kind',
    width: 84,
    render: (row) =>
      h(NTag, { size: 'small', bordered: false, type: kindType[row.kind] }, { default: () => kindLabel[row.kind] }),
  },
  { title: '原值', key: 'before', render: (row) => format(row.before) },
  { title: '新值', key: 'after', render: (row) => format(row.after) },
]
</script>

<template>
  <n-data-table
    v-if="diff.length"
    :columns="columns"
    :data="diff"
    :bordered="false"
    :single-line="false"
    :pagination="false"
    size="small"
  />
  <div v-else class="muted small">没有字段差异</div>
</template>
