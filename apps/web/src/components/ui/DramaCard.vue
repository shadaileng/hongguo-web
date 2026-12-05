<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ActionMap } from './types';

export interface DramaCardItem {
  seriesId?: string;
  title?: string;
  cover?: string;
  episodeCount?: number;
  episodeLabel?: string;
  tags?: string[];
  rank?: number | null;
  heat?: string;
  badge?: string;
}

const props = defineProps<{ item?: DramaCardItem; actions?: ActionMap }>();

const failed = ref(false);
watch(
  () => props.item?.cover,
  () => {
    failed.value = false;
  },
);

const title = computed(() => props.item?.title || '未命名短剧');
const meta = computed(
  () =>
    props.item?.episodeLabel ||
    (props.item?.episodeCount ? `共 ${props.item.episodeCount} 集` : ''),
);
const tags = computed(() => (props.item?.tags ?? []).slice(0, 2));

function open(): void {
  if (props.item) props.actions?.open?.(props.item);
}
</script>

<template>
  <article
    class="group cursor-pointer focus-ring rounded-2xl"
    role="button"
    tabindex="0"
    @click="open"
    @keydown.enter.prevent="open"
    @keydown.space.prevent="open"
  >
    <div
      class="relative overflow-hidden rounded-2xl border border-line bg-surface-2 shadow-card transition duration-300 group-hover:-translate-y-1 group-hover:border-accent/40"
    >
      <img
        v-if="item?.cover && !failed"
        :src="item.cover"
        :alt="title"
        class="aspect-[2/3] w-full object-cover transition duration-500 group-hover:scale-105"
        loading="lazy"
        @error="failed = true"
      />
      <div
        v-else
        class="grid aspect-[2/3] place-items-center bg-gradient-to-br from-slate-700 via-slate-800 to-slate-950 text-4xl font-semibold text-slate-500"
      >
        {{ title.slice(0, 1) }}
      </div>
      <span
        v-if="item?.rank"
        class="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-xs font-semibold text-amber-300 backdrop-blur"
      >
        TOP {{ item.rank }}
      </span>
      <span
        v-if="item?.heat"
        class="absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-slate-200 backdrop-blur"
      >
        {{ item.heat }}
      </span>
      <span
        v-if="item?.badge"
        class="absolute right-2 top-2 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-semibold text-slate-900 shadow-sm"
      >
        {{ item.badge }}
      </span>
    </div>
    <h3 class="mt-2 line-clamp-2 text-sm font-medium leading-5">{{ title }}</h3>
    <p v-if="meta" class="mt-0.5 text-xs text-muted">{{ meta }}</p>
    <div v-if="tags.length" class="mt-1 flex flex-wrap gap-1">
      <span
        v-for="tag in tags"
        :key="tag"
        class="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] text-muted"
      >
        {{ tag }}
      </span>
    </div>
  </article>
</template>
