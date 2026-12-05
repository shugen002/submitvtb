<script setup lang="ts">
import type { FieldDiff } from '../types'

defineProps<{ diff: FieldDiff[] }>()

function format(value: unknown): string {
  if (value === undefined) return '—'
  if (value === null) return 'null'
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}

const labels: Record<FieldDiff['kind'], string> = {
  added: '新增',
  removed: '删除',
  changed: '修改',
}
</script>

<template>
  <div v-if="!diff.length" class="muted small">没有字段差异</div>
  <table v-else class="diff">
    <thead>
      <tr>
        <th>字段</th>
        <th>变更</th>
        <th>原值</th>
        <th>新值</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="row in diff" :key="row.path + row.kind">
        <td class="path">{{ row.path }}</td>
        <td><span class="badge" :class="row.kind">{{ labels[row.kind] }}</span></td>
        <td class="before">{{ format(row.before) }}</td>
        <td class="after">{{ format(row.after) }}</td>
      </tr>
    </tbody>
  </table>
</template>
