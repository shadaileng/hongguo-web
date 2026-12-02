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
 */
function trackRequests(api: HongguoApi): HongguoApi {
  const loading = useLoadingStore(pinia);
  return new Proxy(api, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        loading.begin();
        try {
          const result = (value as (...input: unknown[]) => unknown).apply(target, args);
          if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
            return Promise.resolve(result).finally(() => loading.end());
          }
          loading.end();
          return result;
        } catch (error) {
          loading.end();
          throw error;
        }
      };
    },
  });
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
