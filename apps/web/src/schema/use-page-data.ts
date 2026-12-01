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

  async function reload(): Promise<void> {
    const current = ++token;
    const page = schema.value;
    if (!page) {
      state.loading = false;
      state.error = '页面 schema 不存在';
      state.errorKind = 'input';
      return;
    }

    state.loading = true;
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

  return { state, reload };
}
