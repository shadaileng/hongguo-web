<script setup lang="ts">
import { computed } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{ page?: number; totalPages?: number; total?: number; actions?: ActionMap }>(),
  { page: 1, totalPages: 1, total: 0 },
);

const canPrev = computed(() => props.page > 1);
const canNext = computed(() => props.page < props.totalPages);

function go(page: number): void {
  if (page >= 1 && page <= props.totalPages && page !== props.page) {
    props.actions?.change?.({ page });
  }
}
</script>

<template>
  <div v-if="totalPages > 1" class="mt-8 flex flex-wrap items-center justify-center gap-3">
    <button
      type="button"
      class="focus-ring rounded-full border border-line bg-surface px-4 py-2 text-sm transition disabled:cursor-not-allowed disabled:opacity-40"
      :disabled="!canPrev"
      @click="go(page - 1)"
    >
      上一页
    </button>
    <span class="text-sm text-muted">
      第 {{ page }} / {{ totalPages }} 页
      <template v-if="total"> · 共 {{ total }} 条</template>
    </span>
    <button
      type="button"
      class="focus-ring rounded-full border border-line bg-surface px-4 py-2 text-sm transition disabled:cursor-not-allowed disabled:opacity-40"
      :disabled="!canNext"
      @click="go(page + 1)"
    >
      下一页
    </button>
  </div>
</template>
