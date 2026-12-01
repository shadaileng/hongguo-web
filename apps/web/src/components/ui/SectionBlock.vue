<script setup lang="ts">
import type { ActionMap } from './types';

defineProps<{ title?: string; description?: string; actions?: ActionMap }>();
</script>

<template>
  <section class="mt-12 first:mt-0">
    <div v-if="title || description" class="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 v-if="title" class="text-xl font-semibold tracking-tight sm:text-2xl">{{ title }}</h2>
        <p v-if="description" class="mt-1 max-w-2xl text-sm text-muted">{{ description }}</p>
      </div>
      <slot name="actions" />
    </div>
    <slot />
  </section>
</template>
