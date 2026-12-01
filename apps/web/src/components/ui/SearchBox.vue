<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import type { ActionMap } from './types';
import { getApi } from '../../services/client';

const props = withDefaults(
  defineProps<{
    placeholder?: string;
    value?: string;
    size?: 'md' | 'lg';
    suggest?: boolean;
    actions?: ActionMap;
  }>(),
  { placeholder: '搜索剧名、演员或关键词', value: '', size: 'md', suggest: false },
);

const text = ref(props.value ?? '');
const suggestions = ref<string[]>([]);
const active = ref(-1);
let timer: ReturnType<typeof setTimeout> | null = null;
let sequence = 0;

watch(
  () => props.value,
  (value) => {
    text.value = value ?? '';
  },
);

watch(text, (value) => {
  if (!props.suggest) return;
  if (timer) clearTimeout(timer);
  const current = ++sequence;
  const prefix = value.trim();
  if (!prefix) {
    suggestions.value = [];
    active.value = -1;
    return;
  }
  timer = setTimeout(async () => {
    try {
      const api = getApi();
      const list = api.suggest ? await api.suggest(prefix) : [];
      if (current === sequence) {
        suggestions.value = list;
        active.value = -1;
      }
    } catch {
      if (current === sequence) {
        suggestions.value = [];
        active.value = -1;
      }
    }
  }, 250);
});

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
});

function submit(): void {
  suggestions.value = [];
  active.value = -1;
  props.actions?.submit?.(text.value.trim());
}

function choose(value: string): void {
  text.value = value;
  submit();
}

function onKeydown(event: KeyboardEvent): void {
  if (!suggestions.value.length) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    active.value = (active.value + 1) % suggestions.value.length;
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    active.value = (active.value - 1 + suggestions.value.length) % suggestions.value.length;
  } else if (event.key === 'Escape') {
    suggestions.value = [];
    active.value = -1;
  } else if (event.key === 'Enter' && active.value >= 0) {
    const selected = suggestions.value[active.value];
    if (selected) choose(selected);
  }
}
</script>

<template>
  <form class="flex w-full items-center gap-2" @submit.prevent="submit">
    <div class="relative flex-1">
      <span class="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted">
        <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.2-3.2" stroke-linecap="round" />
        </svg>
      </span>
      <input
        v-model="text"
        type="search"
        :placeholder="placeholder"
        :class="[
          'focus-ring w-full rounded-2xl border border-line bg-surface pl-11 pr-4 text-ink placeholder:text-muted',
          size === 'lg' ? 'py-3.5 text-base' : 'py-2.5 text-sm',
        ]"
        @keydown="onKeydown"
      />
      <div
        v-if="suggest && suggestions.length"
        class="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-2xl border border-line bg-surface shadow-lg"
      >
        <button
          v-for="(item, index) in suggestions"
          :key="item"
          type="button"
          class="focus-ring block w-full px-4 py-2 text-left text-sm transition hover:bg-surface-2"
          :class="index === active ? 'bg-surface-2 text-accent-strong' : 'text-ink'"
          @click="choose(item)"
        >
          {{ item }}
        </button>
      </div>
    </div>
    <button
      type="submit"
      :class="[
        'focus-ring shrink-0 rounded-2xl bg-accent font-medium text-white shadow-glow transition hover:bg-accent-strong',
        size === 'lg' ? 'px-6 py-3.5 text-base' : 'px-4 py-2.5 text-sm',
      ]"
    >
      搜索
    </button>
  </form>
</template>
