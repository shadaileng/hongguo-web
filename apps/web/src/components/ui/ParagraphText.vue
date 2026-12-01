<script setup lang="ts">
import { computed } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{ text?: string; tone?: 'default' | 'muted'; actions?: ActionMap }>(),
  { tone: 'default' },
);

const classes = computed(() => [
  'whitespace-pre-line text-sm leading-7 sm:text-[15px]',
  props.tone === 'muted' ? 'text-muted' : 'text-ink',
]);
</script>

<template>
  <p :class="classes">{{ text }}</p>
</template>
