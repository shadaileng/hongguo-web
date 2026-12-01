import { defineStore } from 'pinia';
import type { SeriesSearchResult, SourceId } from '@hongguo/core';
import { getApi } from '../services/client';

export const useSequelStore = defineStore('sequels', {
  state: () => ({
    result: null as SeriesSearchResult | null,
    loading: false,
    error: null as string | null,
    seriesId: '' as string,
    seriesTitle: '' as string,
  }),
  actions: {
    async find(seriesId: string, title: string, source: SourceId = 'hongguo'): Promise<void> {
      this.seriesId = String(seriesId ?? '');
      this.seriesTitle = String(title ?? '');
      this.loading = true;
      this.error = null;
      this.result = null;
      try {
        const api = getApi();
        if (!api.findSequels) throw new Error('当前模式不支持续作搜索');
        this.result = await api.findSequels(
          { seriesId: this.seriesId, title: String(title ?? '') },
          { query: { source } },
        );
        if (!this.result.success) this.error = this.result.error ?? '未找到续作';
      } catch (error) {
        this.error = error instanceof Error ? error.message : '续作搜索失败';
      } finally {
        this.loading = false;
      }
    },
  },
});
