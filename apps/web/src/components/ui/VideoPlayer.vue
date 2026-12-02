<script setup lang="ts">
import { onDeactivated, ref, watch } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{
    src?: string;
    poster?: string;
    autoplay?: boolean;
    /** Playback rate applied to the element (1 = normal speed). */
    rate?: number;
    actions?: ActionMap;
  }>(),
  { src: '', poster: '', autoplay: false, rate: 1 },
);

const video = ref<HTMLVideoElement | null>(null);

/** New elements (per `:key="src"`) start at 1x, so re-apply after metadata loads. */
function applyRate(): void {
  const element = video.value;
  if (!element) return;
  const rate = Number.isFinite(props.rate) && props.rate > 0 ? props.rate : 1;
  if (element.playbackRate !== rate) element.playbackRate = rate;
}

watch(() => props.rate, applyRate);

/** KeepAlive 缓存播放页时暂停，避免离开后后台继续播放/出声。 */
onDeactivated(() => {
  const element = video.value;
  if (element && !element.paused) element.pause();
});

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
      ref="video"
      :key="src"
      :src="src"
      :poster="poster"
      class="max-h-[72vh] w-full bg-black"
      controls
      playsinline
      :autoplay="autoplay"
      preload="metadata"
      @loadedmetadata="applyRate"
      @ended="ended"
    />
    <div v-else class="grid aspect-video w-full place-items-center text-sm text-slate-400">
      暂无可用片源
    </div>
  </div>
</template>
