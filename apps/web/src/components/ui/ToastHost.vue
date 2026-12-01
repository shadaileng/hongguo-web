<script setup lang="ts">
import { onBeforeUnmount } from 'vue';
import { pinia } from '../../stores/pinia';
import { useToastStore } from '../../stores/toast';

const toast = useToastStore(pinia);

onBeforeUnmount(() => toast.clear());

function toneClass(kind: string): string {
  if (kind === 'success') return 'border-emerald-500/60 bg-emerald-950/90 text-emerald-100';
  if (kind === 'error') return 'border-red-500/60 bg-red-950/90 text-red-100';
  return 'border-line bg-surface-2/95 text-ink';
}
</script>

<template>
  <div
    class="pointer-events-none fixed right-3 top-3 z-50 flex w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-2 sm:right-6 sm:top-6"
    aria-live="polite"
    aria-atomic="false"
  >
    <button
      v-for="item in toast.items"
      :key="item.id"
      type="button"
      class="focus-ring pointer-events-auto rounded-xl border px-4 py-3 text-left text-sm shadow-lg backdrop-blur transition hover:brightness-110"
      :class="toneClass(item.kind)"
      @click="toast.dismiss(item.id)"
    >
      {{ item.message }}
    </button>
  </div>
</template>
