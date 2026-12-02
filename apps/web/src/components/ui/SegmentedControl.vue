<script setup lang="ts">
import { computed } from 'vue';
import type { ActionMap } from './types';

export interface SegmentOption {
  value: string;
  label: string;
}

const props = withDefaults(
  defineProps<{
    label?: string;
    value?: string | number;
    options?: SegmentOption[];
    actions?: ActionMap;
  }>(),
  { label: '', value: '', options: () => [] },
);

const current = computed(() => String(props.value));

function select(option: SegmentOption): void {
  props.actions?.change?.({ value: option.value });
}
</script>

<template>
  <div class="flex items-center gap-2">
    <span v-if="label" class="shrink-0 text-sm font-medium text-muted">{{ label }}</span>
    <div
      role="group"
      :aria-label="label || undefined"
      class="inline-flex items-center gap-0.5 rounded-full border border-line bg-surface-2 p-0.5"
    >
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        :aria-pressed="current === option.value"
        class="focus-ring rounded-full px-2.5 py-1 text-xs font-medium transition"
        :class="
          current === option.value
            ? 'bg-accent text-white'
            : 'text-muted hover:bg-surface hover:text-ink'
        "
        @click="select(option)"
      >
        {{ option.label }}
      </button>
    </div>
  </div>
</template>
