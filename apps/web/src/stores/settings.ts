import { defineStore } from 'pinia';
import type { SourceId } from '@hongguo/core';

export type LineMode = 'bff' | 'direct';
export type Quality = 'auto' | '1080p' | '720p' | '540p' | '480p' | '360p';

/** Playback rates offered on the play page (1x always present). */
export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;

export interface SettingsState {
  mode: LineMode;
  apiBase: string;
  autoplay: boolean;
  autoplayNext: boolean;
  playbackRate: number;
  /** Last volume the user set (0..1). Applied on player mount. */
  volume: number;
  quality: Quality;
  source: SourceId;
  dark: boolean;
}

const STORAGE_KEY = 'hongguo.settings.v1';
const MODES: LineMode[] = ['bff', 'direct'];
const QUALITIES: Quality[] = ['auto', '1080p', '720p', '540p', '480p', '360p'];
const SOURCES: SourceId[] = ['hongguo', 'dramabox', 'reelshort', 'hema', 'xifan'];

function defaults(): SettingsState {
  return {
    mode: 'bff',
    // 留空表示使用相对路径（同源 BFF），避免非 localhost 部署时跨域/CORS 问题
    apiBase: import.meta.env.VITE_API_BASE || '',
    autoplay: true,
    autoplayNext: true,
    playbackRate: 1,
    volume: 1,
    quality: 'auto',
    source: 'hongguo',
    dark: true,
  };
}

/** Coerce a stored/hand-written value to the type the field already has. */
function coerceLike(current: unknown, value: unknown): unknown {
  if (typeof current === 'boolean') return value === true || value === 'true' || value === 1;
  if (typeof current === 'number') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : current;
  }
  return value === undefined || value === null ? current : String(value);
}

/** Snap to the nearest offered rate so stored/extreme values never reach `<video>`. */
function nearestRate(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  return PLAYBACK_RATES.reduce((best, rate) =>
    Math.abs(rate - value) < Math.abs(best - value) ? rate : best,
  );
}

function sanitize(input: Partial<SettingsState>): Partial<SettingsState> {
  const base = defaults();
  const output: Partial<SettingsState> = {};
  if (MODES.includes(input.mode as LineMode)) output.mode = input.mode;
  if (QUALITIES.includes(input.quality as Quality)) output.quality = input.quality;
  if (SOURCES.includes(input.source as SourceId)) output.source = input.source;
  if (typeof input.autoplay !== 'undefined') output.autoplay = coerceLike(base.autoplay, input.autoplay) as boolean;
  if (typeof input.autoplayNext !== 'undefined') output.autoplayNext = coerceLike(base.autoplayNext, input.autoplayNext) as boolean;
  if (typeof input.playbackRate !== 'undefined') {
    const rate = Number(input.playbackRate);
    if ((PLAYBACK_RATES as readonly number[]).includes(rate)) output.playbackRate = rate;
  }
  if (typeof input.dark !== 'undefined') output.dark = coerceLike(base.dark, input.dark) as boolean;
  if (typeof input.volume !== 'undefined') {
    const vol = Number(input.volume);
    if (Number.isFinite(vol)) output.volume = Math.min(1, Math.max(0, vol));
  }
  if (typeof input.apiBase === 'string' && input.apiBase.trim()) output.apiBase = input.apiBase.trim();
  return output;
}

function load(): SettingsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...defaults(), ...sanitize(JSON.parse(raw) as Partial<SettingsState>) };
  } catch {
    /* ignore corrupted storage */
  }
  return defaults();
}

export const useSettingsStore = defineStore('settings', {
  state: (): SettingsState => load(),
  getters: {
    snapshot(state): Record<string, unknown> {
      return { ...state };
    },
  },
  actions: {
    persist(): void {
      try {
        const { mode, apiBase, autoplay, autoplayNext, playbackRate, volume, quality, source, dark } = this;
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ mode, apiBase, autoplay, autoplayNext, playbackRate, volume, quality, source, dark }));
      } catch {
        /* storage may be unavailable */
      }
    },
    applyTheme(): void {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.theme = this.dark ? 'dark' : 'light';
      }
    },
    set(key: string, value: unknown): void {
      if (!(key in this.$state)) return;
      const state = this.$state as unknown as Record<string, unknown>;
      let next = coerceLike(state[key], value);
      if (key === 'playbackRate') next = nearestRate(Number(next));
      else if (key === 'volume') {
        const vol = Number(next);
        next = Number.isFinite(vol) ? Math.min(1, Math.max(0, vol)) : state[key];
      }
      state[key] = next;
      this.applyTheme();
      this.persist();
    },
    setPath(path: string, value: unknown): void {
      const key = path.split('.').filter(Boolean).pop() ?? path;
      this.set(key, value);
    },
  },
});
