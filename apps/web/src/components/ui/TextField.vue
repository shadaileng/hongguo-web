<script setup lang="ts">
import { ref, watch } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{
    label?: string;
    value?: string;
    placeholder?: string;
    hint?: string;
    type?: 'text' | 'password';
    actions?: ActionMap;
  }>(),
  { label: '', value: '', placeholder: '', hint: '', type: 'text' },
);

const text = ref(props.value ?? '');
watch(
  () => props.value,
  (value) => {
    text.value = value ?? '';
  },
);

function commit(): void {
  if (text.value !== props.value) props.actions?.commit?.({ value: text.value.trim() });
}
</script>

<template>
  <label class="block">
    <span v-if="label" class="mb-1.5 block text-sm font-medium text-ink">{{ label }}</span>
    <input
      v-model="text"
      :type="type"
      :placeholder="placeholder"
      class="focus-ring w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink placeholder:text-muted"
      @blur="commit"
      @keydown.enter.prevent="commit"
    />
    <span v-if="hint" class="mt-1 block text-xs text-muted">{{ hint }}</span>
  </label>
</template>
