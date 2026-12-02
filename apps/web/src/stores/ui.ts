import { defineStore } from 'pinia';

/**
 * Ephemeral UI chrome state. Unlike `settings`, these are NOT persisted —
 * they reset on reload, which is correct for transient view modes.
 *
 * `immersive` hides the global header/footer/background so a page (currently
 * the play page) can fill the whole browser viewport without occupying the
 * physical display (i.e. NOT the browser Fullscreen API).
 */
export const useUiStore = defineStore('ui', {
  state: () => ({
    /** Hide global chrome (header/footer) and let the active page fill the viewport. */
    immersive: false,
  }),
  actions: {
    setImmersive(value: boolean): void {
      this.immersive = Boolean(value);
    },
    toggleImmersive(): void {
      this.immersive = !this.immersive;
    },
    clearImmersive(): void {
      this.immersive = false;
    },
  },
});
