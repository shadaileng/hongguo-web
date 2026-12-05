<script setup lang="ts">
import { onDeactivated, onUnmounted, ref, watch } from 'vue';
import type { ActionMap } from './types';
import { preloadNextEpisode, clearPreloaded } from '../../services/preload';
import { useSettingsStore } from '../../stores/settings';
import { usePlaybackPositionStore } from '../../stores/playback-position';
import { useToastStore } from '../../stores/toast';
import { pinia } from '../../stores/pinia';

const settings = useSettingsStore(pinia);
const positionStore = usePlaybackPositionStore(pinia);
const toast = useToastStore(pinia);

const props = withDefaults(
  defineProps<{
    src?: string;
    poster?: string;
    autoplay?: boolean;
    /** Playback rate applied to the element (1 = normal speed). */
    rate?: number;
    actions?: ActionMap;
    /** Series ID for preload (next episode). */
    preloadSeriesId?: string;
    /** Current episode vid (used to compute the next). */
    preloadCurrentVid?: string;
    /** Next episode vid to preload. */
    preloadNextVid?: string;
    /** Episode vid used to look up the saved playback position. */
    positionVid?: string;
  }>(),
  {
    src: '',
    poster: '',
    autoplay: false,
    rate: 1,
    preloadSeriesId: '',
    preloadCurrentVid: '',
    preloadNextVid: '',
    positionVid: '',
  },
);

const video = ref<HTMLVideoElement | null>(null);

/** Whether we have applied the saved playback position for the current src. */
let positionApplied = false;

/**
 * Apply the saved playback position + user volume to a freshly-mounted video
 * element. The native <video> resets volume to the browser default (usually
 * 1.0) on every remount, so we re-apply the user's preferred volume each time.
 */
function applyRate(): void {
  const element = video.value;
  if (!element) return;
  const rate = Number.isFinite(props.rate) && props.rate > 0 ? props.rate : 1;
  if (element.playbackRate !== rate) element.playbackRate = rate;
}

function applySavedState(): void {
  const element = video.value;
  if (!element) return;

  // Volume: always apply the user's last-set volume (browser default is 1.0).
  const volume = Number.isFinite(settings.volume) ? settings.volume : 1;
  element.volume = volume;
  element.muted = volume === 0;

  // Playback position: only resume if we haven't applied it yet for this src.
  if (!positionApplied && props.positionVid) {
    const saved = positionStore.get(props.positionVid);
    if (saved) {
      element.currentTime = saved.time;
    }
    positionApplied = true;
  }
}

/**
 * A <video> error event cannot expose the HTTP status (e.g. a 502 from the
 * media proxy), so map the common network/source failures to an actionable
 * toast. Show at most once per source to avoid repeated toasts on retries.
 */
let toastShownForSrc = '';
function onVideoError(event: Event): void {
  const src = String(props.src ?? '');
  if (!src || toastShownForSrc === src) return;
  const code = (event.target as HTMLVideoElement | null)?.error?.code;
  toast.error(
    code === 2 || code === 4
      ? '片源加载失败（可能已过期或网络异常），请点击「刷新片源」重试'
      : '视频播放失败，请稍后重试或点击「刷新片源」',
  );
  toastShownForSrc = src;
}

/** New elements (per `:key="src"`) start at 1x, so re-apply after metadata loads. */
function onLoadedMetadata(): void {
  applyRate();
  applySavedState();
  if (props.preloadNextVid && props.preloadSeriesId) {
    void preloadNextEpisode({
      seriesId: props.preloadSeriesId,
      currentVid: props.preloadCurrentVid,
      nextVid: props.preloadNextVid,
    });
  }
}

/** Reset the "position applied" flag whenever the source changes. */
watch(
  () => props.src,
  () => {
    positionApplied = false;
  },
);

watch(() => props.rate, applyRate);

/**
 * Periodically save the playback position while the video is playing, so the
 * user can resume if they leave mid-episode. Saves at most once per 5s and
 * on pause/seek/unmount.
 */
let lastSavedTime = 0;
let saveTimer: ReturnType<typeof setInterval> | null = null;

function savePositionNow(): void {
  const element = video.value;
  if (!element || !props.positionVid) return;
  const time = element.currentTime;
  const duration = Number.isFinite(element.duration) ? element.duration : 0;
  lastSavedTime = time;
  positionStore.save(props.positionVid, time, duration);
}

function onTimeUpdate(): void {
  const element = video.value;
  if (!element || !props.positionVid) return;
  const now = element.currentTime;
  if (now - lastSavedTime < 5) return; // at most one save per 5s of video time
  savePositionNow();
}

function onPause(): void {
  savePositionNow();
}

/** Persist the current volume whenever the user changes it. */
function onVolumeChange(): void {
  const element = video.value;
  if (!element) return;
  settings.set('volume', element.muted ? 0 : element.volume);
}

function ensureSaveTimer(): void {
  if (saveTimer) return;
  saveTimer = setInterval(() => {
    const element = video.value;
    if (element && !element.paused && element.currentTime !== lastSavedTime) {
      savePositionNow();
    }
  }, 5000);
}

function stopSaveTimer(): void {
  if (saveTimer) {
    clearInterval(saveTimer);
    saveTimer = null;
  }
}

/** KeepAlive 缓存播放页时暂停，避免离开后后台继续播放/出声。 */
onDeactivated(() => {
  const element = video.value;
  if (element && !element.paused) element.pause();
  stopSaveTimer();
});

/** Pass the native `ended` event through so the page can play the next episode. */
function ended(event?: Event): void {
  props.actions?.ended?.(event);
  // When an episode ends naturally, clear its saved position so the user
  // starts the next episode from the beginning.
  if (props.positionVid) positionStore.clear(props.positionVid);
}

/** The play page is no longer KeepAlive-cached: stop audio and release resources on unmount. */
onUnmounted(() => {
  const element = video.value;
  if (element && !element.paused) element.pause();
  clearPreloaded();
  stopSaveTimer();
  savePositionNow();
});

// Start the save timer when the video begins playing.
watch(
  () => video.value,
  (element) => {
    if (element) ensureSaveTimer();
  },
  { immediate: true },
);
</script>

<template>
  <div
    class="video-player-shell mx-auto w-full overflow-hidden rounded-[1.75rem] border border-line bg-black shadow-card"
  >
    <video
      v-if="src"
      ref="video"
      :key="src"
      :src="src"
      :poster="poster"
      class="max-h-[72vh] w-full bg-black"
      controls
      playsinline
      :autoplay="autoplay"
      preload="metadata"
      @loadedmetadata="onLoadedMetadata"
      @error="onVideoError"
      @ended="ended"
      @timeupdate="onTimeUpdate"
      @pause="onPause"
      @volumechange="onVolumeChange"
    />
    <div v-else class="grid aspect-video w-full place-items-center text-sm text-slate-400">
      暂无可用片源
    </div>
  </div>
</template>
