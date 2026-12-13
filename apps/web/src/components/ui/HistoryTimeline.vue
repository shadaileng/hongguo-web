<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ActionMap } from './types';

export interface TimelineItem {
  seriesId: string;
  title: string;
  cover: string;
  source: string;
  /** Cloud library kind, used by admin actions. */
  kind?: 'favorite' | 'history';
  /** Added timestamp in milliseconds. */
  addedAt: number;
  /** Optional play time in milliseconds (duration of last episode). */
  durationMs?: number;
  /** Optional watched seconds on this entry. */
  watchedMs?: number;
  /** 1-based index of the last episode opened (history cards only). */
  lastEpisodeIndex?: number;
  /** True when another device wrote a divergent version recently. */
  conflict?: boolean;
}

type Bucket = 'today' | 'yesterday' | 'earlier';

const props = withDefaults(
  defineProps<{
    items?: TimelineItem[];
    activeSeriesId?: string;
    actions?: ActionMap;
    emptyMessage?: string;
    removeTitle?: string;
  }>(),
  {
    activeSeriesId: '',
    emptyMessage: '暂无观看历史',
    removeTitle: '移除这条历史',
  },
);

function open(item: TimelineItem): void {
  props.actions?.open?.(item);
}
function remove(item: TimelineItem): void {
  props.actions?.remove?.(item);
}

function bucketOf(addedAt: number): Bucket {
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (addedAt >= dayStart) return 'today';
  if (addedAt >= dayStart - 86_400_000) return 'yesterday';
  return 'earlier';
}

/** "今天 14:05" / "昨天 22:31" / "2026-11-30". */
function timeLabel(addedAt: number): string {
  if (!addedAt) return '';
  const d = new Date(addedAt);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const bucket = bucketOf(addedAt);
  if (bucket === 'today') return `今天 ${hh}:${mm}`;
  if (bucket === 'yesterday') return `昨天 ${hh}:${mm}`;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "MM:SS" or "H:MM:SS". */
function durationLabel(ms?: number): string {
  if (!ms || ms <= 0) return '';
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

function watchedLabel(item: TimelineItem): string {
  const watched = item.watchedMs ? durationLabel(item.watchedMs) : '';
  if (watched) {
    const total = item.durationMs ? durationLabel(item.durationMs) : '';
    return total ? `${watched} / ${total}` : watched;
  }
  return item.durationMs ? `已看完 ${durationLabel(item.durationMs)}` : '';
}

const allItems = computed(() => {
  const list = (props.items ?? []).map((item) => ({ ...item, seriesId: String(item.seriesId ?? '') }));
  const seen = new Set<string>();
  return list.filter((item) => {
    if (!item.seriesId) return false;
    if (seen.has(item.seriesId)) return false;
    seen.add(item.seriesId);
    return true;
  });
});

interface BucketGroup {
  key: Bucket;
  label: string;
  items: TimelineItem[];
}

const groups = computed<BucketGroup[]>(() => {
  const today: TimelineItem[] = [];
  const yesterday: TimelineItem[] = [];
  const earlier: TimelineItem[] = [];
  for (const item of allItems.value) {
    const bucket = bucketOf(item.addedAt);
    if (bucket === 'today') today.push(item);
    else if (bucket === 'yesterday') yesterday.push(item);
    else earlier.push(item);
  }
  const out: BucketGroup[] = [];
  if (today.length) out.push({ key: 'today', label: '今天', items: today });
  if (yesterday.length) out.push({ key: 'yesterday', label: '昨天', items: yesterday });
  if (earlier.length) out.push({ key: 'earlier', label: '更早', items: earlier });
  return out;
});

const empty = computed(() => groups.value.length === 0);

/**
 * Virtualization for large "earlier" buckets. When a group has more than
 * `EARLY_CAP` items, only the first `EARLY_CAP` are rendered in the DOM;
 * a "show more" button loads the next batch on demand. This keeps the DOM
 * bounded (≤ `EARLY_CAP` cards per group) even for heavy users with 100+
 * history entries, avoiding layout thrash and memory pressure.
 */
const EARLY_CAP = 30;
const visibleCounts = ref<Record<string, number>>({});
function visibleItems(group: BucketGroup): TimelineItem[] {
  const cap = group.key === 'earlier' ? (visibleCounts.value[group.key] ?? EARLY_CAP) : EARLY_CAP;
  return group.items.slice(0, cap);
}
function showMore(group: BucketGroup): void {
  const current = visibleCounts.value[group.key] ?? EARLY_CAP;
  visibleCounts.value[group.key] = current + EARLY_CAP;
}
watch(
  () => props.items,
  () => {
    visibleCounts.value = {};
  },
);

/** Per-card cover load failure, keyed by seriesId. */
const failedCovers = ref<Record<string, boolean>>({});
watch(
  () => props.items,
  () => {
    failedCovers.value = {};
  },
);
function markFailed(seriesId: string): void {
  failedCovers.value[seriesId] = true;
}
</script>

<template>
  <div v-if="!empty" class="flex flex-col gap-10">
    <section v-for="group in groups" :key="group.key" class="timeline-group flex gap-4">
      <div class="timeline-rail flex w-16 shrink-0 flex-col items-center">
        <span
          class="grid h-7 w-7 place-items-center rounded-full border border-line bg-surface-2 text-xs font-medium text-ink"
        >
          {{ group.key === 'today' ? '今' : group.key === 'yesterday' ? '昨' : '早' }}
        </span>
        <span class="mt-2 text-xs text-muted">{{ group.label }}</span>
      </div>

      <div class="grid flex-1 grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        <article
          v-for="item in visibleItems(group)"
          :key="item.seriesId"
          class="group relative cursor-pointer rounded-2xl focus-ring"
          role="button"
          tabindex="0"
          :class="item.seriesId === activeSeriesId ? 'ring-2 ring-accent/40' : ''"
          @click="open(item)"
          @keydown.enter.prevent="open(item)"
          @keydown.space.prevent="open(item)"
        >
          <div
            class="relative overflow-hidden rounded-2xl border border-line bg-surface-2 shadow-card transition duration-300 group-hover:-translate-y-1 group-hover:border-accent/40"
          >
            <img
              v-if="item.cover && !failedCovers[item.seriesId]"
              :src="item.cover"
              :alt="item.title"
              class="aspect-[2/3] w-full object-cover transition duration-500 group-hover:scale-105"
              loading="lazy"
              @error="markFailed(item.seriesId)"
            />
            <div
              v-else
              class="grid aspect-[2/3] place-items-center bg-gradient-to-br from-slate-700 via-slate-800 to-slate-950 text-4xl font-semibold text-slate-500"
            >
              {{ (item.title || '剧').slice(0, 1) }}
            </div>

            <!-- 最后播放集数：左上角，避开右上角移除按钮与底部标签 -->
            <span
              v-if="item.lastEpisodeIndex && item.lastEpisodeIndex > 0"
              class="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-slate-100 backdrop-blur"
            >
              看到第 {{ item.lastEpisodeIndex }} 集
            </span>
            <!-- 时间标签：底部左侧，类似 heat 角标位置 -->
            <span
              v-if="timeLabel(item.addedAt)"
              class="absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-slate-200 backdrop-blur"
            >
              {{ timeLabel(item.addedAt) }}
            </span>
            <!-- 播放时长 / 已看进度：底部右侧 -->
            <span
              v-if="watchedLabel(item)"
              class="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-slate-200 backdrop-blur"
            >
              {{ watchedLabel(item) }}
            </span>

            <!-- 单条移除：右上角 ✕，hover 显示 -->
            <span
              class="focus-ring absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-black/60 text-slate-300 opacity-0 transition group-hover:opacity-100 hover:bg-black/80 hover:text-white focus:opacity-100"
              role="button"
              tabindex="0"
              :title="removeTitle"
              @click.prevent.stop="remove(item)"
              @keydown.enter.prevent.stop="remove(item)"
              @keydown.space.prevent.stop="remove(item)"
            >
              <svg viewBox="0 0 20 20" class="h-3.5 w-3.5" fill="none" aria-hidden="true">
                <path
                  d="M6 6l8 8M14 6l-8 8"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                />
              </svg>
            </span>
          </div>
          <h3 class="mt-2 line-clamp-2 text-sm font-medium leading-5 text-ink">{{ item.title || '未命名短剧' }}</h3>
          <div v-if="item.conflict" class="mt-1 flex flex-wrap gap-1">
            <span class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-600">
              其他设备也有修改
            </span>
          </div>
          <div v-if="item.source" class="mt-1 flex flex-wrap gap-1">
            <span class="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] text-muted">
              {{ item.source }}
            </span>
          </div>
        </article>

        <!-- "Show more" for groups with more items than the visible cap -->
        <button
          v-if="group.items.length > visibleItems(group).length"
          type="button"
          class="col-span-full mt-1 rounded-2xl border border-dashed border-line bg-surface/40 px-4 py-3 text-sm text-muted transition hover:border-accent/40 hover:text-ink focus-ring"
          @click="showMore(group)"
        >
          显示更多（还有 {{ group.items.length - visibleItems(group).length }} 条）
        </button>
      </div>
    </section>
  </div>
  <div
    v-else
    class="rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-10 text-center text-sm text-muted"
  >
    {{ emptyMessage }}
  </div>
</template>
