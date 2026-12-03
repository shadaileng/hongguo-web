import { onActivated, onMounted, reactive, watch, type ComputedRef } from 'vue';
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

/**
 * Cached pages are reused instantly when navigating back. Data older than this
 * is refreshed in the background (old content stays on screen, top bar shows).
 */
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Pages backed by local, frequently mutated data (favorites / history / form
 * state) bypass the TTL: their instance stays cached for instant DOM restore,
 * but the data source always re-reads the store on activation.
 */
const VOLATILE_PAGES = new Set(['library', 'history', 'settings', 'editor', 'play']);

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
  const state = reactive<PageDataState>({ loading: true, error: null, errorKind: null, data: {} });
  let token = 0;
  /** 已至少成功渲染过一次后，后续切换（如 tab/query 变化）保留旧内容，避免整页闪骨架。 */
  const hasRendered = reactive({ value: false });

  /**
   * Route-level cache bookkeeping. `activeSignature` is the context whose data
   * is currently on screen; `inFlight` prevents duplicate parallel reloads.
   */
  let activeSignature = '';
  let activeLoadedAt = 0;
  let inFlight = '';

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
  function signature(): string {
    return [
      schema.value?.id ?? '',
      route.fullPath,
      settings.mode,
      settings.apiBase,
      settings.source,
      settings.quality,
    ].join('|');
  }

  /** 路由/设置变化或缓存过期时取数；命中缓存且未过期则直接复用。 */
  function maybeReload(withSeed = false): void {
    if (!isCurrentPage()) return;
    const sig = signature();
    if (sig === inFlight) return;
    const cacheable = !VOLATILE_PAGES.has(schema.value?.id ?? '');
    const fresh = cacheable && sig === activeSignature && Date.now() - activeLoadedAt < CACHE_TTL_MS;
    if (fresh) return;
    void runReload(withSeed);
  }

  async function runReload(withSeed: boolean): Promise<void> {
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

    const sig = signature();
    const current = ++token;
    inFlight = sig;

    // 首次加载才整页骨架；后续重载入保留旧内容，由全局顶部进度条提示刷新。
    if (hasRendered.value) {
      state.loading = false;
      updating.value = true;
    } else {
      state.loading = true;
    }
    state.error = null;
    state.errorKind = null;
    const ctx = buildContext();

    // Sources already supplied by the seed (detail / episode / next) need no fetch.
    const specs = seeded ? page.data.filter((spec) => !(spec.id in seeded)) : page.data;
    const results = await Promise.allSettled(
      specs.map(async (spec) => {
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
    updating.value = false;
    hasRendered.value = true;
    inFlight = '';

    // Only a successful load counts as fresh, so failed pages retry on return.
    if (!error) {
      activeSignature = sig;
      activeLoadedAt = Date.now();
    }
  }

  /** Public refresh: always re-fetches, never consumes a hand-off snapshot. */
  const reload = (): Promise<void> => runReload(false);

  onMounted(() => maybeReload(true));
  // KeepAlive 页面重新激活时复用缓存；过期则后台刷新（保留旧内容）。
  onActivated(maybeReload);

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
