import { defineStore } from 'pinia';

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

const MAX_ITEMS = 5;
const MAX_MESSAGE_LENGTH = 200;
const DEFAULT_DURATION_MS = 3000;

function safeMessage(message: unknown): string {
  return String(message ?? '')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

export const useToastStore = defineStore('toast', {
  state: () => ({
    items: [] as ToastItem[],
    nextId: 1,
    timers: new Map<number, ReturnType<typeof setTimeout>>(),
  }),
  actions: {
    show(message: unknown, kind: ToastKind = 'info', durationMs = DEFAULT_DURATION_MS): number | null {
      const text = safeMessage(message);
      if (!text) return null;
      const id = this.nextId++;
      this.items.push({ id, message: text, kind });
      while (this.items.length > MAX_ITEMS) {
        const removed = this.items.shift();
        if (removed) this.clearTimer(removed.id);
      }
      if (durationMs > 0) {
        this.timers.set(
          id,
          setTimeout(() => this.dismiss(id), durationMs),
        );
      }
      return id;
    },
    success(message: unknown): number | null {
      return this.show(message, 'success');
    },
    error(message: unknown): number | null {
      return this.show(message, 'error');
    },
    info(message: unknown): number | null {
      return this.show(message, 'info');
    },
    dismiss(id: number): void {
      this.clearTimer(id);
      this.items = this.items.filter((item) => item.id !== id);
    },
    clear(): void {
      for (const timer of this.timers.values()) clearTimeout(timer);
      this.timers.clear();
      this.items = [];
    },
    clearTimer(id: number): void {
      const timer = this.timers.get(id);
      if (timer) clearTimeout(timer);
      this.timers.delete(id);
    },
  },
});
