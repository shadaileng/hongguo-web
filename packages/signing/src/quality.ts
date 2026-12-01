import type { SignedPlayOption } from './client.js';

export type Quality = 'auto' | '1080p' | '720p' | '540p' | '480p' | '360p';
const QUALITIES: readonly Quality[] = ['auto', '1080p', '720p', '540p', '480p', '360p'];

export function normalizeQuality(value: unknown): Quality {
  const quality = String(value ?? '') as Quality;
  if (!QUALITIES.includes(quality)) {
    throw new TypeError('清晰度只支持 auto / 1080p / 720p / 540p / 480p / 360p');
  }
  return quality;
}

export function meetsQuality(
  dimensions: { width?: number | null; height?: number | null },
  quality: Quality,
): boolean {
  const requested = normalizeQuality(quality);
  if (requested === 'auto') return true;
  const values = [Number(dimensions.width), Number(dimensions.height)];
  return values.every((value) => Number.isFinite(value) && value > 0) &&
    Math.min(...values) >= Number.parseInt(requested, 10);
}

function codecRank(option: SignedPlayOption): number {
  const codec = option.codec.toLowerCase();
  if (['h264', 'avc', 'avc1'].includes(codec)) return 0;
  if (['hevc', 'h265', 'hvc1', 'hev1', 'bytevc1'].includes(codec)) return 1;
  return 3;
}

function pixels(option: SignedPlayOption): number {
  return option.width && option.height ? Math.min(option.width, option.height) : 0;
}

/**
 * Selects one playable option without silently falling back to a lower tier.
 * Returns null when the requested quality is unavailable.
 */
export function selectPlayOption(
  options: readonly SignedPlayOption[],
  requested: Quality = 'auto',
): SignedPlayOption | null {
  const quality = normalizeQuality(requested);
  const candidates = options.filter((option) => meetsQuality(option, quality));
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    if (quality === 'auto') return pixels(b) - pixels(a) || codecRank(a) - codecRank(b);
    // For an explicit tier, prefer the smallest rendition that still meets it
    // (no silent up- or down-grade), then the most compatible codec.
    return pixels(a) - pixels(b) || codecRank(a) - codecRank(b);
  });
  return candidates[0] ?? null;
}
