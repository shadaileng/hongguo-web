import { defineStore } from 'pinia';

/**
 * Global in-flight request counter. Any request made through `getApi()` bumps
 * this, so the top progress bar and the header indicator reflect *all* loading
 * (page data, search suggestions, updates check, …), not just the current page.
 */
export const useLoadingStore = defineStore('loading', {
  state: () => ({
    pending: 0,
  }),
  getters: {
    active: (state): boolean => state.pending > 0,
  },
  actions: {
    begin(): void {
      this.pending += 1;
    },
    end(): void {
      this.pending = Math.max(0, this.pending - 1);
    },
    reset(): void {
      this.pending = 0;
    },
    async track<T>(task: () => Promise<T> | T): Promise<T> {
      this.begin();
      try {
        return await task();
      } finally {
        this.end();
      }
    },
  },
});
