<script setup lang="ts">
import type { ActionMap } from './types';

defineProps<{ actions?: ActionMap }>();
</script>

<template>
  <main class="mx-auto w-full max-w-7xl px-4 pb-24 pt-6 sm:px-6 lg:px-8">
    <slot />
  </main>
</template>
