import type { HongguoApi } from '@hongguo/core';
import { createBffClient } from '@hongguo/client';
import { createBrowserHongguoClient } from '@hongguo/core/browser';
import { pinia } from '../stores/pinia';
import { useLoadingStore } from '../stores/loading';
import { useSettingsStore } from '../stores/settings';

interface CachedClient {
  key: string;
  api: HongguoApi;
}

let cached: CachedClient | null = null;

/**
 * Wrap every API method so the global loading store sees all in-flight
 * requests. Doing this here (instead of per store) also covers search
 * suggestions and background jobs that call `getApi()` directly.
 *
 * Implemented as a plain object (not a Proxy) that explicitly binds the 10
 * known `HongguoApi` methods. A `Proxy` adds 2–5 µs per call via
 * `Reflect.get` + trampoline; a flat object is a plain property access.
 */
function trackRequests(api: HongguoApi): HongguoApi {
  const loading = useLoadingStore(pinia);

  function wrap<T extends (...args: never[]) => unknown>(fn: T | undefined): T | undefined {
    if (!fn) return undefined;
    return function wrapped(...args: Parameters<T>) {
      loading.begin();
      try {
        const result = fn.apply(api, args);
        if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
          return Promise.resolve(result).finally(() => loading.end());
        }
        loading.end();
        return result;
      } catch (error) {
        loading.end();
        throw error;
      };
    } as T;
  }

  return {
    listCatalog: wrap(api.listCatalog),
    search: wrap(api.search),
    getDetail: wrap(api.getDetail),
    listNewReleases: wrap(api.listNewReleases),
    suggest: wrap(api.suggest),
    searchSeries: wrap(api.searchSeries),
    findSequels: wrap(api.findSequels),
    fetchSeriesFields: wrap(api.fetchSeriesFields),
    listSeriesPlan: wrap(api.listSeriesPlan),
    getPlaySource: wrap(api.getPlaySource),
  } as HongguoApi;
}

/** Resolve the active API implementation from the settings store. */
export function getApi(): HongguoApi {
  const settings = useSettingsStore(pinia);
  const key = `${settings.mode}|${settings.apiBase}`;
  if (cached?.key === key) return cached.api;

  const client: HongguoApi =
    settings.mode === 'direct'
      ? createBrowserHongguoClient()
      : createBffClient({ baseUrl: settings.apiBase });
  const api = trackRequests(client);

  cached = { key, api };
  return api;
}

export function resetApiClient(): void {
  cached = null;
}
