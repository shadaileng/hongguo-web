<script setup lang="ts">
import { computed } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{
    label?: string;
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
    disabled?: boolean;
    actions?: ActionMap;
  }>(),
  { label: '按钮', variant: 'primary', disabled: false },
);

const classes = computed(
  () =>
    ({
      primary: 'bg-accent text-white shadow-glow hover:bg-accent-strong',
      secondary: 'border border-line bg-surface-2 text-ink hover:border-accent/50',
      ghost: 'text-muted hover:bg-surface-2 hover:text-ink',
      danger: 'bg-red-500 text-white hover:bg-red-400',
    })[props.variant],
);

function click(): void {
  if (!props.disabled) props.actions?.click?.();
}
</script>

<template>
  <button
    type="button"
    :disabled="disabled"
    :class="[
      'focus-ring inline-flex items-center justify-center rounded-full px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40',
      classes,
    ]"
    @click="click"
  >
    {{ label }}
  </button>
</template>
