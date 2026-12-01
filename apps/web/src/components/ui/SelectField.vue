<script setup lang="ts">
import type { ActionMap } from './types';

export interface SelectOption {
  value: string;
  label: string;
}

const props = withDefaults(
  defineProps<{
    label?: string;
    value?: string;
    options?: SelectOption[];
    hint?: string;
    actions?: ActionMap;
  }>(),
  { label: '', value: '', options: () => [], hint: '' },
);

function change(event: Event): void {
  const target = event.target as HTMLSelectElement;
  props.actions?.change?.({ value: target.value });
}
</script>

<template>
  <label class="block">
    <span v-if="label" class="mb-1.5 block text-sm font-medium text-ink">{{ label }}</span>
    <select
      class="focus-ring w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink"
      :value="value"
      @change="change"
    >
      <option v-for="option in options" :key="option.value" :value="option.value">
        {{ option.label }}
      </option>
    </select>
    <span v-if="hint" class="mt-1 block text-xs text-muted">{{ hint }}</span>
  </label>
</template>
