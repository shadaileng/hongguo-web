<script setup lang="ts">
import { computed } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{ text?: string; level?: 1 | 2 | 3; actions?: ActionMap }>(),
  { level: 2 },
);

const tag = computed(() => `h${props.level}`);
const classes = computed(() =>
  props.level === 1
    ? 'text-2xl font-semibold tracking-tight sm:text-3xl'
    : props.level === 3
      ? 'text-base font-semibold'
      : 'text-xl font-semibold tracking-tight sm:text-2xl',
);
</script>

<template>
  <component :is="tag" :class="classes">{{ text }}</component>
</template>
