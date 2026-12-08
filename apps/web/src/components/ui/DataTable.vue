<script setup lang="ts">
import type { ActionMap } from './types';

export interface DataTableColumn {
  key: string;
  label: string;
}

const props = withDefaults(
  defineProps<{
    columns?: DataTableColumn[];
    rows?: Array<Record<string, unknown>>;
    emptyMessage?: string;
    actions?: ActionMap;
  }>(),
  { columns: () => [], rows: () => [], emptyMessage: '暂无数据' },
);

function select(row: Record<string, unknown>): void {
  props.actions?.select?.(row);
}
</script>

<template>
  <div class="overflow-hidden rounded-xl border border-line bg-surface">
    <table class="w-full text-left text-sm">
      <thead class="bg-surface-2 text-xs uppercase tracking-wide text-muted">
        <tr>
          <th v-for="column in columns" :key="column.key" class="px-4 py-2.5 font-medium">
            {{ column.label }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="(row, index) in rows"
          :key="String(row.id ?? index)"
          class="cursor-pointer border-t border-line transition hover:bg-surface-2"
          @click="select(row)"
        >
          <td v-for="column in columns" :key="column.key" class="px-4 py-2.5 text-ink">
            {{ row[column.key] ?? '' }}
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="Math.max(1, columns.length)" class="px-4 py-6 text-center text-muted">
            {{ emptyMessage }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
