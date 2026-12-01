<script setup lang="ts">
import { computed } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{ variant?: 'poster' | 'wide'; actions?: ActionMap }>(),
  { variant: 'poster' },
);

const classes = computed(() =>
  props.variant === 'wide'
    ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3'
    : 'grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6',
);
</script>

<template>
  <div :class="classes">
    <slot />
  </div>
</template>
