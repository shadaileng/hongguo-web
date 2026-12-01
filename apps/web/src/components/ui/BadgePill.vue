<script setup lang="ts">
import { computed } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{
    text?: string;
    tone?: 'accent' | 'neutral' | 'success' | 'warning';
    actions?: ActionMap;
  }>(),
  { tone: 'neutral' },
);

const classes = computed(
  () =>
    ({
      accent: 'bg-accent-soft text-accent-strong',
      neutral: 'bg-surface-2 text-muted',
      success: 'bg-emerald-500/15 text-emerald-300',
      warning: 'bg-amber-500/15 text-amber-300',
    })[props.tone],
);
</script>

<template>
  <span
    v-if="text"
    :class="['inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium', classes]"
  >
    {{ text }}
  </span>
</template>
