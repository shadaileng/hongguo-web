import { defineStore } from 'pinia';
import type { CatalogResult, SourceId } from '@hongguo/core';
import { getApi } from '../services/client';
import { isFreshEntry } from './cache-freshness';

export interface CatalogEntry {
  result: CatalogResult | null;
  loading: boolean;
  error: string | null;
  loadedAt: number;
}

export interface CatalogLoadInput {
  category?: string;
  genre?: string;
  page?: number;
  source?: SourceId;
  forceRefresh?: boolean;
}

export const useCatalogStore = defineStore('catalog', {
  state: () => ({
    entries: {} as Record<string, CatalogEntry>,
  }),
  actions: {
    async load(input: CatalogLoadInput = {}): Promise<CatalogResult> {
      const category = input.category ?? 'real-drama';
      const genre = input.genre ?? '';
      const page = Number(input.page) || 1;
      const key = `${input.source ?? 'hongguo'}|${category}|${genre}|${page}`;
      const existing = this.entries[key];
      if (existing?.result && isFreshEntry(existing, input.forceRefresh)) return existing.result;

      this.entries[key] = {
        result: existing?.result ?? null,
        loading: true,
        error: null,
        loadedAt: existing?.loadedAt ?? 0,
      };
      try {
        const result = await getApi().listCatalog({
          category,
          genre,
          page,
          source: input.source,
          forceRefresh: input.forceRefresh,
        });
        this.entries[key] = { result, loading: false, error: null, loadedAt: Date.now() };
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.entries[key] = {
          result: existing?.result ?? null,
          loading: false,
          error: message,
          loadedAt: existing?.loadedAt ?? 0,
        };
        throw error;
      }
    },
    invalidate(): void {
      this.entries = {};
    },
  },
});
