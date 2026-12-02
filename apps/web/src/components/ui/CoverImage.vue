<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ActionMap } from './types';

const props = withDefaults(
  defineProps<{
    src?: string;
    alt?: string;
    ratio?: 'poster' | 'wide';
    actions?: ActionMap;
  }>(),
  { src: '', alt: '', ratio: 'poster' },
);

const failed = ref(false);
const loaded = ref(false);
watch(
  () => props.src,
  () => {
    failed.value = false;
    loaded.value = false;
  },
);

const ratioClass = computed(() => (props.ratio === 'wide' ? 'aspect-video' : 'aspect-[2/3]'));
</script>

<template>
  <div
    :class="[
      'overflow-hidden rounded-2xl border border-line bg-surface-2 shadow-card',
      ratio === 'wide' ? 'w-full' : 'w-32 shrink-0 sm:w-44',
    ]"
  >
    <img
      v-if="src && !failed"
      :src="src"
      :alt="alt"
      :class="[
        'h-full w-full object-cover transition-opacity duration-200',
        loaded ? 'opacity-100' : 'opacity-0',
        ratioClass,
      ]"
      loading="lazy"
      decoding="async"
      @load="loaded = true"
      @error="failed = true"
    />
    <!-- Loading shimmer: shown until the image loads (or fails). The gradient
         plus a moving sheen gives a perceptible placeholder so first paint is
         not a hard "flash" from empty to full. -->
    <div
      v-if="(src && !loaded && !failed) || (failed || !src)"
      :class="[
        'relative grid place-items-center overflow-hidden bg-gradient-to-br from-slate-700 via-slate-800 to-slate-950 text-3xl font-semibold text-slate-500',
        ratioClass,
      ]"
    >
      <span aria-hidden="true" class="select-none">{{ (alt || '剧').slice(0, 1) }}</span>
      <span
        v-if="src && !loaded && !failed"
        class="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/5 to-transparent animate-[shimmer_1.2s_ease-in-out_infinite]"
        aria-hidden="true"
      />
    </div>
  </div>
</template>

<style scoped>
/* Shimmer keyframes. Scoped so they don't collide with global utilities. */
@keyframes shimmer {
  100% {
    transform: translateX(100%);
  }
}
</style>
