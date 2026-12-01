<script setup lang="ts">
import { computed } from 'vue';
import { parseSeasonTitle } from '@hongguo/core';
import type { ActionMap } from './types';

interface TimelineItem {
  seriesId: string;
  title: string;
  cover: string;
  source: string;
  /** Added timestamp in milliseconds. */
  addedAt: number;
  /** Whether the item appears in another drama's update info as a sequel. */
  isSequel?: boolean;
}

/** Group label buckets: "今天" / "昨天" / "更早". */
type Bucket = 'today' | 'yesterday' | 'earlier';

const props = withDefaults(
  defineProps<{
    items?: TimelineItem[];
    activeSeriesId?: string;
    actions?: ActionMap;
  }>(),
  { activeSeriesId: '' },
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

function timeLabel(addedAt: number): string {
  if (!addedAt) return '';
  const diffMs = Date.now() - addedAt;
  if (diffMs < 60_000) return '刚刚';
  if (diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)} 分钟前`;
  if (diffMs < 86_400_000) return `${Math.floor(diffMs / 3_600_000)} 小时前`;
  const label = bucketOf(addedAt);
  if (label === 'today') {
    const d = new Date(addedAt);
    return `今天 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  if (label === 'yesterday') {
    const d = new Date(addedAt);
    return `昨天 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  const d = new Date(addedAt);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function title(item: TimelineItem): string {
  const base = parseSeasonTitle(item.title).base;
  return base || item.title || '未命名短剧';
}

const allItems = computed(() => {
  const list = (props.items ?? [])
    .map((item) => ({ ...item, seriesId: String(item.seriesId ?? '') }))
    .filter((item) => item.seriesId);
  const seen = new Set<string>();
  return list.filter((item) => {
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
</script>

<template>
  <div v-if="!empty" class="timeline flex flex-col gap-10">
    <section v-for="group in groups" :key="group.key" class="timeline-group flex gap-4">
      <div class="timeline-rail flex w-16 shrink-0 flex-col items-center">
        <span
          class="grid h-7 w-7 place-items-center rounded-full border border-line bg-surface-2 text-xs font-medium text-ink"
        >
          {{ group.key === 'today' ? '今' : group.key === 'yesterday' ? '昨' : '早' }}
        </span>
        <span class="mt-2 text-xs text-muted">{{ group.label }}</span>
      </div>

      <div class="grid flex-1 grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
        <button
          v-for="item in group.items"
          :key="item.seriesId"
          type="button"
          class="focus-ring group flex flex-col rounded-xl border border-line bg-surface p-2 text-left transition hover:border-accent/50"
          :class="item.seriesId === activeSeriesId ? 'border-accent ring-2 ring-accent/40' : ''"
          @click="open(item)"
        >
          <div class="relative aspect-[2/1] overflow-hidden rounded-lg bg-black">
            <img
              v-if="item.cover"
              :src="item.cover"
              :alt="item.title"
              class="h-full w-full object-cover"
              loading="lazy"
            />
            <span
              class="absolute bottom-1 right-1 rounded bg-black/70 px-1 py-0.5 text-[10px] font-medium text-white"
            >
              {{ item.source || 'hongguo' }}
            </span>
            <span
              v-if="item.isSequel"
              class="absolute left-1 top-1 rounded bg-accent px-1 py-0.5 text-[10px] font-semibold text-white"
            >
              新季
            </span>
          </div>
          <div class="mt-2 flex items-start justify-between gap-2 px-1">
            <div class="min-w-0">
              <p class="truncate text-sm font-medium text-ink">{{ title(item) }}</p>
              <p class="mt-0.5 text-[11px] text-muted">{{ timeLabel(item.addedAt) }}</p>
            </div>
            <span
              class="focus-ring inline-flex h-6 w-6 shrink-0 place-items-center rounded-full border border-line text-muted transition hover:border-accent/50 hover:text-accent-strong"
              role="button"
              tabindex="0"
              title="移除历史"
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
        </button>
      </div>
    </section>
  </div>
  <div v-else class="rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-10 text-center text-sm text-muted">
    暂无观看历史
  </div>
</template>
