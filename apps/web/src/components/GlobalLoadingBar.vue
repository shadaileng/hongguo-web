<script setup lang="ts">
/** Fixed top progress bar + floating badge; visibility is debounced by the caller. */
defineProps<{ visible: boolean }>();
</script>

<template>
  <Transition name="loading-bar">
    <div
      v-if="visible"
      class="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px] overflow-hidden bg-accent/15"
      role="progressbar"
      aria-label="加载中"
    >
      <div
        class="loading-bar__track h-full w-2/5 rounded-full bg-gradient-to-r from-accent via-accent-strong to-accent shadow-[0_0_12px_rgba(244,63,94,0.65)]"
      />
    </div>
  </Transition>

  <Transition name="loading-fade">
    <div
      v-if="visible"
      class="pointer-events-none fixed bottom-5 right-5 z-[60] flex items-center gap-2 rounded-full border border-line bg-surface/95 px-3.5 py-2 text-xs font-medium text-ink shadow-card backdrop-blur"
      aria-live="polite"
    >
      <span class="loading-spinner h-3.5 w-3.5 rounded-full border-2 border-line border-t-accent" />
      加载中…
    </div>
  </Transition>
</template>
