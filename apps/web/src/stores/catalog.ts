import { defineStore } from 'pinia';
import type { CatalogResult, SourceId } from '@hongguo/core';
import { getApi } from '../services/client';

export interface CatalogEntry {
  result: CatalogResult | null;
  loading: boolean;
  error: string | null;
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
      if (existing?.result && !input.forceRefresh) return existing.result;

      this.entries[key] = { result: existing?.result ?? null, loading: true, error: null };
      try {
        const result = await getApi().listCatalog({
          category,
          genre,
          page,
          source: input.source,
          forceRefresh: input.forceRefresh,
        });
        this.entries[key] = { result, loading: false, error: null };
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.entries[key] = { result: null, loading: false, error: message };
        throw error;
      }
    },
    invalidate(): void {
      this.entries = {};
    },
  },
});
