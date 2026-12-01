<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ActionMap } from './types';

export interface EpisodeItem {
  vid: string;
  index: number;
  title?: string;
  webAvailable?: boolean | null;
  locked?: boolean;
}

const props = withDefaults(
  defineProps<{
    episodes?: EpisodeItem[];
    activeVid?: string;
    actions?: ActionMap;
    /** Collapse the middle when the grid exceeds this many rows. */
    maxRows?: number;
    /** Use range tabs (1-30 / 31-60 ...) on the play page. */
    paged?: boolean;
    pageSize?: number;
  }>(),
  { maxRows: 5, paged: false, pageSize: 30 },
);

function select(episode: EpisodeItem): void {
  props.actions?.select?.(episode);
}

// Mirrors the Tailwind breakpoints used by the grid classes below.
const viewportWidth = ref(typeof window === 'undefined' ? 0 : window.innerWidth);
const onResize = (): void => {
  viewportWidth.value = window.innerWidth;
};
onMounted(() => window.addEventListener('resize', onResize));
onBeforeUnmount(() => window.removeEventListener('resize', onResize));

const columns = computed(() =>
  viewportWidth.value >= 1024 ? 12 : viewportWidth.value >= 768 ? 10 : viewportWidth.value >= 640 ? 8 : 5,
);
const all = computed(() => props.episodes ?? []);
const rows = computed(() => Math.ceil(all.value.length / columns.value));
const shouldCollapse = computed(() => !props.paged && rows.value > props.maxRows);
const collapsed = ref(true);
const edgeCount = computed(() => columns.value * 2);
const head = computed(() => all.value.slice(0, edgeCount.value));
const tailStart = computed(() => Math.max(edgeCount.value, all.value.length - edgeCount.value));
const tail = computed(() => all.value.slice(tailStart.value));
const hiddenCount = computed(() => Math.max(0, all.value.length - head.value.length - tail.value.length));
const isCollapsed = computed(() => shouldCollapse.value && collapsed.value);

const totalPages = computed(() => Math.ceil(all.value.length / props.pageSize));
const page = ref(0);
function syncPageToActive(): void {
  if (!props.paged) return;
  const index = all.value.findIndex((episode) => episode.vid === props.activeVid);
  if (index >= 0) page.value = Math.floor(index / props.pageSize);
}
watch(() => props.activeVid, syncPageToActive, { immediate: true });
watch(() => props.paged, syncPageToActive);
watch(all, syncPageToActive);
const pageRanges = computed(() =>
  Array.from({ length: totalPages.value }, (_, index) => {
    const start = index * props.pageSize;
    return { index, label: `${start + 1}-${Math.min(start + props.pageSize, all.value.length)}` };
  }),
);
const pageStart = computed(() => page.value * props.pageSize);
const pageItems = computed(() => all.value.slice(pageStart.value, pageStart.value + props.pageSize));
const visible = computed(() => {
  if (props.paged) return pageItems.value;
  return isCollapsed.value ? [...head.value, ...tail.value] : all.value;
});

function episodeClass(episode: EpisodeItem): string[] {
  return [
    episode.vid === props.activeVid
      ? 'border-accent bg-accent text-white shadow-glow'
      : 'border-line bg-surface text-ink hover:border-accent/50 hover:text-accent-strong',
    episode.locked || episode.webAvailable === false ? 'opacity-60' : '',
  ];
}

function episodeTitle(episode: EpisodeItem): string {
  if (episode.locked) return '该集需 App 签名链路，当前不可播';
  if (episode.webAvailable === false) return '该集在官网可能仅提供预览';
  return `第 ${episode.index} 集`;
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div
      v-if="paged && totalPages > 1"
      class="flex gap-4 overflow-x-auto border-b border-line pb-1 text-sm"
    >
      <button
        v-for="range in pageRanges"
        :key="range.index"
        type="button"
        class="focus-ring shrink-0 border-b-2 px-1 pb-1 transition"
        :class="
          range.index === page
            ? 'border-accent font-medium text-accent-strong'
            : 'border-transparent text-muted hover:text-ink'
        "
        @click="page = range.index"
      >
        {{ range.label }}
      </button>
    </div>

    <div
      class="grid gap-2"
      :class="paged ? 'grid-cols-6' : 'grid-cols-5 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-12'"
    >
      <template v-for="(episode, index) in visible" :key="episode.vid">
        <button
          type="button"
          class="focus-ring rounded-xl border px-0 py-2 text-sm font-medium transition"
          :class="episodeClass(episode)"
          :title="episodeTitle(episode)"
          @click="select(episode)"
        >
          {{ episode.index }}
          <span
            v-if="episode.vid === activeVid"
            aria-hidden="true"
            class="ml-0.5 inline-flex h-3 items-end gap-0.5 align-middle"
          >
            <i class="h-2 w-0.5 animate-pulse rounded bg-current" />
            <i class="h-3 w-0.5 animate-pulse rounded bg-current [animation-delay:150ms]" />
            <i class="h-1.5 w-0.5 animate-pulse rounded bg-current [animation-delay:300ms]" />
          </span>
          <span v-if="episode.locked" aria-hidden="true" class="ml-0.5 text-[10px]">🔒</span>
        </button>
        <button
          v-if="isCollapsed && index === head.length - 1"
          key="expand"
          type="button"
          class="focus-ring col-span-full rounded-xl border border-dashed border-line bg-surface-2 px-3 py-2 text-xs text-muted transition hover:border-accent/50 hover:text-accent-strong"
          @click="collapsed = false"
        >
          展开中间 {{ hiddenCount }} 集
        </button>
      </template>
      <button
        v-if="shouldCollapse && !collapsed"
        key="collapse"
        type="button"
        class="focus-ring col-span-full rounded-xl border border-line bg-surface-2 px-3 py-2 text-xs text-muted transition hover:border-accent/50 hover:text-accent-strong"
        @click="collapsed = true"
      >
        收起中间集数
      </button>
    </div>
  </div>
</template>
