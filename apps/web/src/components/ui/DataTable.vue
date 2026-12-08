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
    removable?: boolean;
    currentUserId?: string;
    actions?: ActionMap;
  }>(),
  {
    columns: () => [],
    rows: () => [],
    emptyMessage: '暂无数据',
    removable: false,
    currentUserId: '',
  },
);

function select(row: Record<string, unknown>): void {
  props.actions?.select?.(row);
}

function remove(row: Record<string, unknown>): void {
  props.actions?.remove?.(row);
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
          <th v-if="removable" class="px-4 py-2.5 text-right font-medium">操作</th>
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
          <td v-if="removable" class="px-4 py-2.5 text-right">
            <button
              v-if="String(row.id ?? '') !== currentUserId"
              type="button"
              class="focus-ring rounded-full border border-red-500/40 px-2.5 py-1 text-xs text-red-400 hover:bg-red-500/10"
              @click.stop="remove(row)"
            >
              删除
            </button>
            <span v-else class="text-xs text-muted">当前账号</span>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="columns.length + (removable ? 1 : 0)" class="px-4 py-6 text-center text-muted">
            {{ emptyMessage }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
