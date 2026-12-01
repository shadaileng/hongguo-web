import { onMounted, reactive, watch, type ComputedRef } from 'vue';
import { useRoute } from 'vue-router';
import type { PageDataState, PageSchema } from '@hongguo/schema';
import { pinia } from '../stores/pinia';
import { useSettingsStore } from '../stores/settings';
import { runDataSource } from './data-sources';
import {
  errorMessage,
  evaluateWhen,
  normalizeRouteQuery,
  resolveValue,
  type RuntimeContext,
} from './runtime';

export function usePageData(schema: ComputedRef<PageSchema | undefined>) {
  const route = useRoute();
  const settings = useSettingsStore(pinia);
  const state = reactive<PageDataState>({ loading: true, error: null, errorKind: null, data: {} });
  let token = 0;
  /** 已至少成功渲染过一次后，后续切换（如 tab/query 变化）保留旧内容，避免整页闪骨架。 */
  const hasRendered = reactive({ value: false });

  function buildContext(): RuntimeContext {
    return {
      route: {
        path: route.path,
        params: route.params as Record<string, string>,
        query: normalizeRouteQuery(route.query),
      },
      data: state.data,
      settings: settings.snapshot,
      page: { loading: state.loading, error: state.error },
    };
  }

  /** 非首次的「静默刷新」标志：保留旧内容，仅在顶部显示细进度条。 */
  const updating = reactive({ value: false });

  async function reload(): Promise<void> {
    const current = ++token;
    const page = schema.value;
    if (!page) {
      state.loading = false;
      state.error = '页面 schema 不存在';
      state.errorKind = 'input';
      return;
    }

    // 首次加载才整页骨架；后续重载入保留旧内容，仅显示「更新中」细条。
    if (hasRendered.value) {
      state.loading = false;
      updating.value = true;
    } else {
      state.loading = true;
    }
    state.error = null;
    state.errorKind = null;
    const ctx = buildContext();

    const results = await Promise.allSettled(
      page.data.map(async (spec) => {
        if (!evaluateWhen(spec.when, {}, ctx)) return { id: spec.id, value: null };
        const params = resolveValue<Record<string, unknown>>(spec.params ?? {}, {}, ctx);
        try {
          const value = await runDataSource(spec.source, params);
          return { id: spec.id, value };
        } catch (error) {
          if (spec.optional) return { id: spec.id, value: null };
          throw error;
        }
      }),
    );

    if (current !== token) return;

    const data: Record<string, unknown> = {};
    let error: string | null = null;
    let errorKind: string | null = null;
    for (const result of results) {
      if (result.status === 'fulfilled') data[result.value.id] = result.value.value;
      else if (!error) {
        error = errorMessage(result.reason);
        const kind = (result.reason as { kind?: unknown } | null)?.kind;
        errorKind = typeof kind === 'string' ? kind : null;
      }
    }

    state.data = data;
    state.error = error;
    state.errorKind = errorKind;
    state.loading = false;
    updating.value = false;
    hasRendered.value = true;
  }

  onMounted(() => {
    void reload();
  });

  watch(
    () => [route.fullPath, settings.mode, settings.apiBase],
    () => {
      void reload();
    },
  );

  return { state, reload, hasRendered, updating };
}
