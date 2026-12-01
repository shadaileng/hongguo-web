<script setup lang="ts">
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{
    src?: string;
    poster?: string;
    autoplay?: boolean;
    actions?: ActionMap;
  }>(),
  { src: '', poster: '', autoplay: false },
);

/** Pass the native `ended` event through so the page can play the next episode. */
function ended(event?: Event): void {
  props.actions?.ended?.(event);
}
</script>

<template>
  <div
    class="mx-auto w-full overflow-hidden rounded-[1.75rem] border border-line bg-black shadow-card"
  >
    <video
      v-if="src"
      :key="src"
      :src="src"
      :poster="poster"
      class="max-h-[72vh] w-full bg-black"
      controls
      playsinline
      :autoplay="autoplay"
      preload="metadata"
      @ended="ended"
    />
    <div v-else class="grid aspect-video w-full place-items-center text-sm text-slate-400">
      暂无可用片源
    </div>
  </div>
</template>
