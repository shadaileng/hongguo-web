<script setup lang="ts">
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{ label?: string; value?: boolean; hint?: string; actions?: ActionMap }>(),
  { label: '', value: false, hint: '' },
);

function toggle(): void {
  props.actions?.change?.({ value: !props.value });
}
</script>

<template>
  <div class="flex items-center justify-between gap-4 rounded-xl border border-line bg-surface px-4 py-3">
    <div>
      <p class="text-sm font-medium text-ink">{{ label }}</p>
      <p v-if="hint" class="mt-0.5 text-xs text-muted">{{ hint }}</p>
    </div>
    <button
      type="button"
      role="switch"
      :aria-checked="value"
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
