<script setup lang="ts">
import { computed } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{
    gap?: 'sm' | 'md' | 'lg';
    align?: 'start' | 'center' | 'end' | 'baseline';
    justify?: 'start' | 'center' | 'end' | 'between';
    wrap?: boolean;
    grow?: boolean;
    actions?: ActionMap;
  }>(),
  { gap: 'md', align: 'center', justify: 'start', wrap: false, grow: false },
);

const classes = computed(() => [
  'flex',
  { sm: 'gap-2', md: 'gap-4', lg: 'gap-6' }[props.gap],
  { start: 'items-start', center: 'items-center', end: 'items-end', baseline: 'items-baseline' }[
    props.align
  ],
  { start: 'justify-start', center: 'justify-center', end: 'justify-end', between: 'justify-between' }[
    props.justify
  ],
  props.wrap ? 'flex-wrap' : '',
  props.grow ? 'min-w-0 flex-1' : '',
]);
</script>

<template>
  <div :class="classes">
    <slot />
  </div>
</template>
