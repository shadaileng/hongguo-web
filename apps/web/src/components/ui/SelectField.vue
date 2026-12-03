<script setup lang="ts">
import type { ActionMap } from './types';

export interface SelectOption {
  value: string;
  label: string;
}

const props = withDefaults(
  defineProps<{
    label?: string;
    /** String for schema literals, number for settings-backed values (e.g. playbackRate). */
    value?: string | number;
    options?: SelectOption[];
    hint?: string;
    /** `inline` keeps the label beside the control for compact toolbars. */
    variant?: 'block' | 'inline';
    actions?: ActionMap;
  }>(),
  { label: '', value: '', options: () => [], hint: '', variant: 'block' },
);

function change(event: Event): void {
  const target = event.target as HTMLSelectElement;
  props.actions?.change?.({ value: target.value });
}
</script>

<template>
  <label :class="props.variant === 'inline' ? 'inline-flex items-center gap-2' : 'block'">
    <span
      v-if="label"
      :class="
        props.variant === 'inline'
          ? 'shrink-0 text-sm font-medium text-muted'
          : 'mb-1.5 block text-sm font-medium text-ink'
      "
      >{{ label }}</span
    >
    <select
      class="focus-ring rounded-xl border border-line bg-surface text-sm text-ink"
      :class="props.variant === 'inline' ? 'w-auto px-2.5 py-1.5' : 'w-full px-3 py-2.5'"
      :value="value"
      @change="change"
    >
      <option v-for="option in options" :key="option.value" :value="option.value">
        {{ option.label }}
      </option>
    </select>
    <span
      v-if="hint"
      :class="props.variant === 'inline' ? 'text-xs text-muted' : 'mt-1 block text-xs text-muted'"
      >{{ hint }}</span
    >
  </label>
</template>
