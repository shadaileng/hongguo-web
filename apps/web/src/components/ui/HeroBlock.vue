<script setup lang="ts">
import type { ActionMap } from './types';

defineProps<{ eyebrow?: string; title?: string; subtitle?: string; actions?: ActionMap }>();
</script>

<template>
  <section
    class="relative overflow-hidden rounded-[2rem] border border-line bg-surface px-6 py-10 shadow-card sm:px-10 sm:py-14"
  >
    <div class="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-accent/20 blur-3xl" />
    <div class="pointer-events-none absolute -bottom-32 left-1/3 h-64 w-64 rounded-full bg-sky-500/10 blur-3xl" />
    <div class="relative max-w-2xl">
      <p v-if="eyebrow" class="text-xs font-medium uppercase tracking-[0.3em] text-accent-strong">
        {{ eyebrow }}
      </p>
      <h1 class="mt-3 text-3xl font-semibold tracking-tight sm:text-5xl">{{ title }}</h1>
      <p v-if="subtitle" class="mt-4 text-sm leading-6 text-muted sm:text-base">{{ subtitle }}</p>
      <div class="mt-7">
        <slot />
      </div>
    </div>
  </section>
</template>
