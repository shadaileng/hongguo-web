import { defineStore } from 'pinia';
import type { SearchResult, SourceId } from '@hongguo/core';
import { getApi } from '../services/client';

export const useSearchStore = defineStore('search', {
  state: () => ({
    keyword: '',
    page: 1,
    result: null as SearchResult | null,
    loading: false,
    error: null as string | null,
  }),
  actions: {
    async run(keyword: string, page = 1, source: SourceId = 'hongguo', forceRefresh = false): Promise<SearchResult | null> {
      const query = String(keyword ?? '').trim();
      if (!query) {
        this.keyword = '';
        this.page = 1;
        this.result = null;
        this.error = null;
        this.loading = false;
        return null;
      }

      this.keyword = query;
      this.page = Number(page) || 1;
      this.loading = true;
      this.error = null;
      try {
        const result = await getApi().search(query, {
          page: this.page,
          source,
          forceRefresh,
        });
        this.result = result;
        return result;
      } catch (error) {
        this.result = null;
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
      this.error = null;
      this.loading = false;
    },
  },
});
