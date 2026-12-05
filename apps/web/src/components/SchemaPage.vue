<script setup lang="ts">
import { computed, watch } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import type { PageSchema } from '@hongguo/schema';
import { resolvePageSchema } from '../schema/resolve';
import { SchemaRenderer } from './SchemaRenderer';
import { usePageData } from '../schema/use-page-data';
import { useSchemaActions } from '../schema/actions';
import { normalizeRouteQuery, type RuntimeContext } from '../schema/runtime';
import { pinia } from '../stores/pinia';
import { useSettingsStore } from '../stores/settings';
import { usePlayHandoffStore } from '../stores/play-handoff';

const props = defineProps<{ schemaId: string }>();

const route = useRoute();
const router = useRouter();
const settings = useSettingsStore(pinia);
const schema = computed<PageSchema | undefined>(() => resolvePageSchema(props.schemaId));
const { state, reload } = usePageData(schema, () => {
  if (schema.value?.id !== 'play') return null;
  const seriesId = String(route.params.id ?? '');
  const vid = String(route.params.vid ?? '');
  if (!seriesId || !vid) return null;
  const handoff = usePlayHandoffStore(pinia).take(settings.source, seriesId, vid);
  if (!handoff) return null;
  return { detail: handoff.detail, episode: handoff.episode, next: handoff.next };
});

const ctx = computed<RuntimeContext>(() => ({
  route: {
    path: route.path,
    params: route.params as Record<string, string>,
    query: normalizeRouteQuery(route.query),
  },
  data: state.data,
  settings: settings.snapshot,
  page: { loading: state.loading, error: state.error },
}));

const dispatch = useSchemaActions(reload, ctx);

/** Context-specific recovery hints, driven by the upstream error kind. */
const errorHint = computed(() => {
  switch (state.errorKind) {
    case 'preview-only':
      return '该分集在官网仅提供预览或暂未开放公开片源。可返回详情选择其他分集，或稍后重试。';
    case 'not-found':
      return '上游没有返回可用片源或分集数据。可稍后重试，或换一部剧试试。';
    case 'input':
      return '请求参数无效，请返回上一页重新进入。';
    case 'timeout':
      return '上游响应超时，请稍后点击「重试」。';
    case 'upstream':
      return '上游服务暂时不可用（已自动重试一次）。请稍后重试；若持续失败，可在设置中切换片源平台。';
    case 'format':
      return '上游返回的数据格式可能已变化。请稍后重试；若持续失败，请检查是否需要更新解析规则。';
    case 'blocked':
      return '请求被安全策略拦截，请检查输入的地址或参数。';
    default:
      return settings.mode === 'bff'
        ? '请确认 BFF 服务已启动，或在设置中切换到纯前端直连模式。'
        : '浏览器直连受上游 CORS 限制，建议在设置中切换回 BFF 模式。';
  }
});

const showSettingsLink = computed(
  () => !['preview-only', 'not-found', 'input', 'blocked'].includes(state.errorKind ?? ''),
);

watch(
  () => schema.value?.title,
  (title) => {
    if (title) document.title = `${title} · 红果短剧 Web`;
  },
  { immediate: true },
);
</script>

<template>
  <div v-if="!schema" class="mx-auto max-w-3xl px-4 py-24 text-center text-muted">
    页面 schema 不存在。
  </div>

  <div v-else-if="state.loading" class="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
    <div class="h-48 animate-pulse rounded-[2rem] border border-line bg-surface-2" />
    <div class="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
      <div
        v-for="index in 6"
        :key="index"
        class="aspect-[2/3] animate-pulse rounded-2xl border border-line bg-surface-2"
      />
    </div>
  </div>

  <div v-else-if="state.error" class="mx-auto max-w-3xl px-4 py-20">
    <div class="rounded-[2rem] border border-line bg-surface p-8 text-center shadow-card">
      <p class="text-xs font-medium uppercase tracking-[0.3em] text-accent-strong">加载失败</p>
      <h2 class="mt-3 text-xl font-semibold">{{ state.error }}</h2>
      <p class="mt-2 text-sm text-muted">{{ errorHint }}</p>
      <div class="mt-6 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          class="focus-ring rounded-full bg-accent px-4 py-2 text-sm font-medium text-white shadow-glow transition hover:bg-accent-strong"
          @click="reload(true)"
        >
          重试
        </button>
        <button
          type="button"
          class="focus-ring rounded-full border border-line bg-surface-2 px-4 py-2 text-sm font-medium text-ink transition hover:border-accent/50"
          @click="router.back()"
        >
          返回上一页
        </button>
        <RouterLink
          v-if="showSettingsLink"
          to="/settings"
          class="focus-ring rounded-full border border-line bg-surface-2 px-4 py-2 text-sm font-medium text-ink transition hover:border-accent/50"
        >
          打开设置
        </RouterLink>
      </div>
    </div>
  </div>

  <SchemaRenderer v-else :node="schema.layout" :scope="{}" :ctx="ctx" :dispatch="dispatch" />
</template>
