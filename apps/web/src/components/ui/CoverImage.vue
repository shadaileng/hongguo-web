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
watch(
  () => props.src,
  () => {
    failed.value = false;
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
      :class="['h-full w-full object-cover', ratioClass]"
      loading="lazy"
      @error="failed = true"
    />
    <div
      v-else
      :class="[
        'grid place-items-center bg-gradient-to-br from-slate-700 via-slate-800 to-slate-950 text-3xl font-semibold text-slate-500',
        ratioClass,
      ]"
    >
      {{ (alt || '剧').slice(0, 1) }}
    </div>
  </div>
</template>
