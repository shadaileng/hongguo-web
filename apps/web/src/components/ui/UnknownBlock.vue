<script setup lang="ts">
import type { ActionMap } from './types';

defineProps<{ nodeType?: string; actions?: ActionMap }>();
</script>

<template>
  <div class="rounded-2xl border border-dashed border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
    未注册的 schema 组件：<code class="font-mono">{{ nodeType }}</code>
  </div>
</template>
