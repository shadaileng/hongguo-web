import { onBeforeUnmount, readonly, ref, watch, type Ref } from 'vue';

export interface DelayedFlagOptions {
  /** Wait before showing, so ultra-fast requests never flash the indicator. */
  showDelay?: number;
  /** Keep the indicator visible for at least this long once it appears. */
  minVisible?: number;
}

/**
 * Turn a high-frequency boolean (e.g. "any request in flight") into a stable
 * visibility flag: no flash for fast requests, no premature hide for slow ones.
 */
export function useDelayedFlag(
  source: () => boolean,
  options: DelayedFlagOptions = {},
): Readonly<Ref<boolean>> {
  const showDelay = options.showDelay ?? 80;
  const minVisible = options.minVisible ?? 400;
  const visible = ref(false);
  let showTimer: ReturnType<typeof setTimeout> | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let shownAt = 0;

  function clearShow(): void {
    if (showTimer) {
      clearTimeout(showTimer);
      showTimer = null;
    }
  }

  function clearHide(): void {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  watch(source, (active) => {
    if (active) {
      clearHide();
      if (visible.value) return;
      clearShow();
      showTimer = setTimeout(() => {
        visible.value = true;
        shownAt = Date.now();
        showTimer = null;
      }, showDelay);
      return;
    }

    clearShow();
    if (!visible.value) return;
    const wait = Math.max(0, minVisible - (Date.now() - shownAt));
    clearHide();
    hideTimer = setTimeout(() => {
      visible.value = false;
      hideTimer = null;
    }, wait);
  });

  onBeforeUnmount(() => {
    clearShow();
    clearHide();
  });

  return readonly(visible);
}
