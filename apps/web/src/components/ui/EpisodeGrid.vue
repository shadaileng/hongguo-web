<script setup lang="ts">
import type { ActionMap } from './types';

export interface EpisodeItem {
  vid: string;
  index: number;
  title?: string;
  webAvailable?: boolean | null;
  locked?: boolean;
}

const props = defineProps<{
  episodes?: EpisodeItem[];
  activeVid?: string;
  actions?: ActionMap;
}>();

function select(episode: EpisodeItem): void {
  props.actions?.select?.(episode);
}
</script>

<template>
  <div class="grid grid-cols-5 gap-2 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-12">
    <button
      v-for="episode in episodes ?? []"
      :key="episode.vid"
      type="button"
      class="focus-ring rounded-xl border px-0 py-2 text-sm font-medium transition"
      :class="[
        episode.vid === activeVid
          ? 'border-accent bg-accent text-white shadow-glow'
          : 'border-line bg-surface text-ink hover:border-accent/50 hover:text-accent-strong',
        episode.locked || episode.webAvailable === false ? 'opacity-60' : '',
      ]"
      :title="
        episode.locked
          ? '该集需 App 签名链路，当前不可播'
          : episode.webAvailable === false
            ? '该集在官网可能仅提供预览'
            : `第 ${episode.index} 集`
      "
      @click="select(episode)"
    >
      {{ episode.index }}
      <span v-if="episode.locked" aria-hidden="true" class="ml-0.5 text-[10px]">🔒</span>
    </button>
  </div>
</template>
