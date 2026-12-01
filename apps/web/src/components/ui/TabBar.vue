<script setup lang="ts">
import { computed } from 'vue';
import type { ActionMap } from './types';

export interface TabItem {
  value: string;
  label: string;
}

const props = withDefaults(
  defineProps<{
    tabs?: TabItem[];
    /** Active tab value; falls back to the first tab when empty. */
    active?: string;
    actions?: ActionMap;
  }>(),
  { active: '' },
);

const activeValue = computed(
  () => props.active || (props.tabs && props.tabs.length > 0 ? props.tabs[0].value : ''),
);

function select(tab: TabItem): void {
  if (tab.value === activeValue.value) return;
  props.actions?.change?.({ value: tab.value });
}
</script>

<template>
  <nav
    class="mt-12 flex items-center gap-1 overflow-x-auto border-b border-line first:mt-0"
    role="tablist"
  >
    <button
      v-for="tab in tabs ?? []"
      :key="tab.value"
      type="button"
      role="tab"
      class="focus-ring relative shrink-0 px-5 py-3 text-sm transition"
      :class="tab.value === activeValue ? 'font-semibold text-ink' : 'text-muted hover:text-ink'"
      :aria-selected="tab.value === activeValue"
      @click="select(tab)"
    >
      {{ tab.label }}
      <span
        class="absolute inset-x-4 -bottom-px h-0.5 rounded-full bg-accent transition"
        :class="tab.value === activeValue ? 'opacity-100' : 'opacity-0'"
        aria-hidden="true"
      />
    </button>
  </nav>
</template>
