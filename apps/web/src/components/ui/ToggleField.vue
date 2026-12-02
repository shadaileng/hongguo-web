<script setup lang="ts">
import { computed } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{
    label?: string;
    value?: boolean;
    hint?: string;
    /** `card` is the settings-style block; `inline` sits in a toolbar row. */
    variant?: 'card' | 'inline';
    actions?: ActionMap;
  }>(),
  { label: '', value: false, hint: '', variant: 'card' },
);

const rootClasses = computed(() =>
  props.variant === 'inline'
    ? 'flex items-center gap-2.5'
    : 'flex items-center justify-between gap-4 rounded-xl border border-line bg-surface px-4 py-3',
);

const labelClasses = computed(() =>
  props.variant === 'inline' ? 'text-sm font-medium text-muted' : 'text-sm font-medium text-ink',
);

function toggle(): void {
  props.actions?.change?.({ value: !props.value });
}
</script>

<template>
  <div :class="rootClasses">
    <div class="min-w-0">
      <p :class="labelClasses">{{ label }}</p>
      <p v-if="hint && variant === 'card'" class="mt-0.5 text-xs text-muted">{{ hint }}</p>
    </div>
    <button
      type="button"
      role="switch"
      :aria-checked="value"
      :aria-label="label"
      :title="variant === 'inline' ? hint : undefined"
      class="focus-ring relative h-6 w-11 shrink-0 rounded-full transition"
      :class="value ? 'bg-accent' : 'bg-slate-600/60'"
      @click="toggle"
    >
      <span
        class="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition"
        :class="value ? 'left-[1.375rem]' : 'left-0.5'"
      />
    </button>
  </div>
</template>
