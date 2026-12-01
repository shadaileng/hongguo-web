import type { HongguoApi } from '@hongguo/core';
import { createBffClient } from '@hongguo/client';
import { createBrowserHongguoClient } from '@hongguo/core/browser';
import { pinia } from '../stores/pinia';
import { useSettingsStore } from '../stores/settings';

interface CachedClient {
  key: string;
  api: HongguoApi;
}

let cached: CachedClient | null = null;

/** Resolve the active API implementation from the settings store. */
export function getApi(): HongguoApi {
  const settings = useSettingsStore(pinia);
  const key = `${settings.mode}|${settings.apiBase}`;
  if (cached?.key === key) return cached.api;

  const api: HongguoApi =
    settings.mode === 'direct'
      ? createBrowserHongguoClient()
      : createBffClient({ baseUrl: settings.apiBase });

  cached = { key, api };
  return api;
}

export function resetApiClient(): void {
  cached = null;
}
