<script setup lang="ts">
import { computed } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{ gap?: 'sm' | 'md' | 'lg'; grow?: boolean; actions?: ActionMap }>(),
  { gap: 'md', grow: false },
);

const classes = computed(() => [
  'flex flex-col',
  { sm: 'gap-2', md: 'gap-4', lg: 'gap-6' }[props.gap],
  props.grow ? 'min-w-0 flex-1' : '',
]);
</script>

<template>
  <div :class="classes">
    <slot />
  </div>
</template>
