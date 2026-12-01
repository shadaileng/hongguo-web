<script setup lang="ts">
import type { ActionMap } from './types';

defineProps<{ tags?: string[]; actions?: ActionMap }>();
</script>

<template>
  <div v-if="tags?.length" class="flex flex-wrap gap-2">
    <span
      v-for="tag in tags"
      :key="tag"
      class="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs text-muted"
    >
      #{{ tag }}
    </span>
  </div>
</template>
