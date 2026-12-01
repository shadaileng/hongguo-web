<script setup lang="ts">
import { ref, watch } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{
    label?: string;
    value?: string;
    rows?: number;
    hint?: string;
    actions?: ActionMap;
  }>(),
  { label: '', value: '', rows: 18, hint: '', actions: undefined },
);

const text = ref(props.value ?? '');
watch(
  () => props.value,
  (value) => {
    text.value = value ?? '';
  },
);

function onChange(): void {
  props.actions?.change?.({ value: text.value });
}
</script>

<template>
  <label class="block">
    <span v-if="label" class="mb-1.5 block text-sm font-medium text-ink">{{ label }}</span>
    <textarea
      v-model="text"
      :rows="rows"
      spellcheck="false"
      class="focus-ring w-full rounded-xl border border-line bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed text-ink"
      @input="onChange"
    />
    <span v-if="hint" class="mt-1 block text-xs text-muted">{{ hint }}</span>
  </label>
</template>
