import { defineStore } from 'pinia';
import type { SearchResult, SourceId } from '@hongguo/core';
import { getApi } from '../services/client';
import { isFreshEntry } from './cache-freshness';

export const useSearchStore = defineStore('search', {
  state: () => ({
    keyword: '',
    page: 1,
    result: null as SearchResult | null,
    loading: false,
    error: null as string | null,
    loadedKey: '',
    loadedAt: 0,
  }),
  actions: {
    async run(keyword: string, page = 1, source: SourceId = 'hongguo', forceRefresh = false): Promise<SearchResult | null> {
      const query = String(keyword ?? '').trim();
      if (!query) {
        this.keyword = '';
        this.page = 1;
        this.result = null;
        this.loadedKey = '';
        this.loadedAt = 0;
        this.error = null;
        this.loading = false;
        return null;
      }

      const pageNumber = Number(page) || 1;
      const key = `${source}|${query}|${pageNumber}`;
      if (this.result && this.loadedKey === key && isFreshEntry(this, forceRefresh)) {
        return this.result;
      }

      this.keyword = query;
      this.page = pageNumber;
      this.loading = true;
      this.error = null;
      try {
        const result = await getApi().search(query, {
          page: pageNumber,
          source,
          forceRefresh,
        });
        this.result = result;
        this.loadedKey = key;
        this.loadedAt = Date.now();
        return result;
      } catch (error) {
        this.result = null;
        this.loadedKey = '';
        this.loadedAt = 0;
        this.error = error instanceof Error ? error.message : String(error);
        throw error;
      } finally {
        this.loading = false;
      }
    },
    clear(): void {
      this.keyword = '';
      this.page = 1;
      this.result = null;
      this.loadedKey = '';
      this.loadedAt = 0;
      this.error = null;
      this.loading = false;
    },
  },
});
