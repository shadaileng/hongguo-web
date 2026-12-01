<script setup lang="ts">
import type { ActionMap } from './types';

withDefaults(defineProps<{ message?: string; actions?: ActionMap }>(), {
  message: '暂无数据',
});
</script>

<template>
  <div
    class="col-span-full rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-10 text-center text-sm text-muted"
  >
    {{ message }}
  </div>
</template>
