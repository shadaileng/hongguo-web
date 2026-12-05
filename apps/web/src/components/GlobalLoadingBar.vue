<script setup lang="ts">
withDefaults(
  defineProps<{ visible: boolean; label?: string }>(),
  { label: '加载中…' },
);
</script>

<template>
  <Transition name="loading-bar">
    <div
      v-if="visible"
      class="pointer-events-none fixed inset-x-0 top-0 z-[60] h-1 overflow-hidden bg-accent/20"
      role="progressbar"
      :aria-label="label"
    >
      <div
        class="loading-bar__track h-full w-1/3 rounded-full bg-gradient-to-r from-accent via-accent-strong to-accent shadow-[0_0_18px_rgba(244,63,94,0.9)]"
      />
    </div>
  </Transition>

  <Transition name="loading-fade">
    <div
      v-if="visible"
      class="pointer-events-none fixed bottom-5 right-5 z-[60] flex items-center gap-2 rounded-full border border-accent/30 bg-accent px-4 py-2 text-xs font-semibold text-white shadow-[0_8px_30px_rgba(244,63,94,0.35)] backdrop-blur"
      aria-live="polite"
    >
      <span class="loading-spinner h-4 w-4 rounded-full border-2 border-white/40 border-t-white" />
      {{ label }}
    </div>
  </Transition>
</template>
