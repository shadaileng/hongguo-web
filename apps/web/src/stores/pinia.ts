import { createPinia } from 'pinia';

/** Shared Pinia instance so non-component modules can resolve stores. */
export const pinia = createPinia();
