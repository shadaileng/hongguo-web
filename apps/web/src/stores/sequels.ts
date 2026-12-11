import { defineStore } from 'pinia';
import type { SeriesFieldsResult, SeriesSearchResult, SourceId } from '@hongguo/core';
import { getApi } from '../services/client';

export const useSequelStore = defineStore('sequels', {
  state: () => ({
    result: null as SeriesSearchResult | null,
    fields: null as SeriesFieldsResult | null,
    plan: null as SeriesFieldsResult | null,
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
      this.fields = null;
      this.plan = null;
      try {
        const api = getApi();
        if (!api.findSequels) throw new Error('当前模式不支持续作搜索');
        try {
          this.plan = api.listSeriesPlan
            ? await api.listSeriesPlan(this.seriesId)
            : null;
        } catch {
          // Official list is an enrichment; keep the search-based grouping.
          this.plan = { success: false, items: [], partial: true, error: '官方系列剧列表不可用' };
        }
        this.result = await api.findSequels(
          { seriesId: this.seriesId, title: String(title ?? '') },
          { query: { source } },
        );
        // The official plan already provides related seasons; a failing search
        // is then only an enrichment failure and must not look like a hard error.
        const hasPlan = Boolean(this.plan?.success && this.plan.items.length);
        if (!this.result.success && !hasPlan) this.error = this.result.error ?? '未找到续作';
        if (this.result.candidates.length) {
          try {
            this.fields = api.fetchSeriesFields
              ? await api.fetchSeriesFields({
                  seriesId: this.seriesId,
                  candidateIds: this.result.candidates.map((item) => item.seriesId),
                })
              : null;
          } catch {
            // Official fields are an enrichment; keep the search grouping.
            this.fields = { success: false, items: [], partial: true, error: '官方字段查询失败' };
          }
        }
      } catch (error) {
        this.error = error instanceof Error ? error.message : '续作搜索失败';
      } finally {
        this.loading = false;
      }
    },
  },
});
