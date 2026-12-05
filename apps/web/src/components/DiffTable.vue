<script setup lang="ts">
import { h } from 'vue'
import { NDataTable, NTag, type DataTableColumns } from 'naive-ui'
import type { FieldDiff } from '../types'
import { toRows, type DiffRow } from '../labels'

const props = defineProps<{ diff: FieldDiff[] }>()

const kindLabel: Record<FieldDiff['kind'], string> = {
  added: '新增',
  removed: '移除',
  changed: '修改',
}

const kindType: Record<FieldDiff['kind'], 'success' | 'error' | 'warning'> = {
  added: 'success',
  removed: 'error',
  changed: 'warning',
}

const columns: DataTableColumns<DiffRow> = [
  { title: '项目', key: 'label', width: 180, ellipsis: { tooltip: true } },
  {
    title: '变更',
    key: 'kind',
    width: 84,
    render: (row) =>
      h(NTag, { size: 'small', bordered: false, type: kindType[row.kind] }, { default: () => kindLabel[row.kind] }),
  },
  { title: '之前', key: 'before', ellipsis: { tooltip: true } },
  { title: '现在', key: 'after', ellipsis: { tooltip: true } },
]

const rows = () => toRows(props.diff)
</script>

<template>
  <n-data-table
    v-if="diff.length"
    :columns="columns"
    :data="rows()"
    :bordered="false"
    :single-line="false"
    :pagination="false"
    size="small"
  />
  <div v-else class="muted small">没有变化</div>
</template>
