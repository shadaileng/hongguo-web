import { onActivated, onMounted, onUnmounted, reactive, watch, type ComputedRef } from 'vue';
import { useRoute } from 'vue-router';
import type { PageDataState, PageSchema } from '@hongguo/schema';
import { pinia } from '../stores/pinia';
import { useLoadingStore } from '../stores/loading';
import { useSettingsStore } from '../stores/settings';
import { LIBRARY_SYNC_EVENT } from '../stores/library';
import { runDataSource } from './data-sources';
import {
  errorMessage,
  evaluateWhen,
  normalizeRouteQuery,
  resolveValue,
  type RuntimeContext,
} from './runtime';

/**
 * KeepAlive pages are reused instantly, but activation always revalidates.
 * Freshness is decided per data source by its store's short TTL (see
 * `stores/cache-freshness.ts`), so cached content is kept on screen while
 * stale sources are refreshed in the background.
 */

/**
 * `seed` is a one-shot provider of data already available in memory (detail →
 * play hand-off). It is consumed on the first load only, so a manual refresh
 * always re-fetches.
 */
export function usePageData(
  schema: ComputedRef<PageSchema | undefined>,
  seed?: () => Record<string, unknown> | null,
) {
  const route = useRoute();
  const settings = useSettingsStore(pinia);
  const loading = useLoadingStore(pinia);
  const state = reactive<PageDataState>({ loading: true, error: null, errorKind: null, data: {} });
  let token = 0;
  /** 已至少成功渲染过一次后，后续切换（如 tab/query 变化）保留旧内容，避免整页闪骨架。 */
  const hasRendered = reactive({ value: false });

  /** Prevent duplicate parallel reloads from activation + route watchers. */
  let inFlight = '';
  /** KeepAlive also calls onActivated on first mount; onMounted handles the seed. */
  let initialActivation = true;

  /** Consume the seed provider exactly once per page instance. */
  let seedTaken = false;
  function takeSeed(): Record<string, unknown> | null {
    if (seedTaken || !seed) return null;
    seedTaken = true;
    return seed();
  }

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

  /** 非首次的「静默刷新」标志：保留旧内容，由全局顶部进度条提示。 */
  const updating = reactive({ value: false });

  /**
   * 当前路由是否仍指向本页面实例。KeepAlive 会保留多个页面实例，
   * 被缓存的页面不应该响应其它页面的导航。
   */
  function isCurrentPage(): boolean {
    return Boolean(schema.value && route.name === schema.value.id);
  }

  /** 影响取数的上下文指纹：页面、路由参数/查询与数据源设置。 */
  function signature(forceRefresh = false): string {
    return [
      schema.value?.id ?? '',
      route.fullPath,
      settings.mode,
      settings.apiBase,
      settings.source,
      settings.quality,
      forceRefresh ? 'force' : '',
    ].join('|');
  }

  /** 每次路由/设置变化或页面重新激活都校验新鲜度；实际取数由各 store 的 TTL 决定。 */
  function maybeReload(withSeed = false, forceRefresh = false): void {
    if (!isCurrentPage()) return;
    const sig = signature(forceRefresh);
    // A hard refresh already in flight must not be overwritten by a queued soft reload.
    if (sig === inFlight || (!forceRefresh && inFlight === signature(true))) return;
    void runReload(withSeed, forceRefresh);
  }

  async function runReload(withSeed: boolean, forceRefresh = false): Promise<void> {
    const page = schema.value;
    if (!page) {
      state.loading = false;
      state.error = '页面 schema 不存在';
      state.errorKind = 'input';
      return;
    }
    // Ignore reloads triggered by actions of a page that is no longer active.
    if (!isCurrentPage()) return;

    const seeded = withSeed ? takeSeed() : null;
    if (seeded) {
      // Seeded data is available synchronously: render it instead of a skeleton.
      hasRendered.value = true;
      state.data = { ...seeded };
    }

    const sig = signature(forceRefresh);
    const current = ++token;
    inFlight = sig;

    // 首次加载才整页骨架；后台刷新保留旧内容，并让全局指示器可见（即使全部命中 store 缓存）。
    const background = hasRendered.value;
    if (background) {
      state.loading = false;
      updating.value = true;
      loading.beginRefresh();
    } else {
      state.loading = true;
    }
    state.error = null;
    state.errorKind = null;

    try {
      const ctx = buildContext();

      // Sources already supplied by the seed (detail / episode / next) need no fetch.
      const specs = seeded ? page.data.filter((spec) => !(spec.id in seeded)) : page.data;
      const results = await Promise.allSettled(
        specs.map(async (spec) => {
          if (!evaluateWhen(spec.when, {}, ctx)) return { id: spec.id, value: null };
          const params = resolveValue<Record<string, unknown>>(spec.params ?? {}, {}, ctx);
          try {
            const value = await runDataSource(spec.source, {
              ...params,
              forceRefresh: forceRefresh || params.forceRefresh === true,
            });
            return { id: spec.id, value };
          } catch (error) {
            if (spec.optional) return { id: spec.id, value: null };
            throw error;
          }
        }),
      );

      if (current !== token) return;

      const data: Record<string, unknown> = { ...(seeded ?? {}) };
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
      hasRendered.value = true;
    } finally {
      if (background) loading.endRefresh();
      // A newer reload owns the flags when it superseded this one.
      if (current === token) {
        updating.value = false;
        inFlight = '';
      }
    }
  }

  /** Public refresh: bypasses store/BFF caches and never consumes a hand-off snapshot. */
  const reload = (forceRefresh = false): Promise<void> => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    return runReload(false, forceRefresh);
  };

  /** Cloud library sync finished: refresh pages whose data came from that store. */
  function onLibrarySync(): void {
    if (schema.value?.id === 'library') void reload();
  }

  onMounted(() => {
    maybeReload(true);
    if (typeof window !== 'undefined') window.addEventListener(LIBRARY_SYNC_EVENT, onLibrarySync);
    queueMicrotask(() => {
      initialActivation = false;
    });
  });
  onUnmounted(() => {
    if (typeof window !== 'undefined') window.removeEventListener(LIBRARY_SYNC_EVENT, onLibrarySync);
  });
  // KeepAlive 页面重新激活时先保留旧内容，再按数据源 TTL 静默校验新鲜度。
  // 与 watch 合并到同一个防抖窗口，避免激活瞬间重复取数。
  onActivated(() => {
    if (initialActivation) return;
    debouncedMaybeReload();
  });

  /**
   * 防抖重载：watch 会在 route.fullPath / settings.* 每次变化时触发，
   * 用户快速切换 source + quality、或 KeepAlive 激活反复触发时会产生
   * 一串并行的 reload()，每个又拉 N 个数据源。合并到 100ms 窗口内
   * 只跑一次，避免请求风暴。
   */
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  function debouncedMaybeReload(): void {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      maybeReload();
    }, 100);
  }

  watch(
    () => [
      route.fullPath,
      settings.mode,
      settings.apiBase,
      settings.source,
      settings.quality,
    ],
    () => debouncedMaybeReload(),
  );

  return { state, reload, hasRendered, updating };
}
