<script setup lang="ts">
import { computed, onMounted, watch } from 'vue';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { appNav } from '@hongguo/schema';
import { useAuthStore } from './stores/auth';
import { useSettingsStore } from './stores/settings';
import { useLoadingStore } from './stores/loading';
import { useUiStore } from './stores/ui';
import { useDelayedFlag } from './composables/use-delayed-flag';
import ToastHost from './components/ui/ToastHost.vue';
import GlobalLoadingBar from './components/GlobalLoadingBar.vue';

const settings = useSettingsStore();
const loading = useLoadingStore();
const ui = useUiStore();
const auth = useAuthStore();
const route = useRoute();

onMounted(() => void auth.bootstrap());

/**
 * Page revalidation is tracked separately from network requests: a cached
 * refresh can finish without any HTTP call, so it must still be visible.
 * Both flags keep the indicator up briefly so quick refreshes are noticeable.
 */
const showRefreshing = useDelayedFlag(() => loading.isRefreshing, {
  showDelay: 0,
  minVisible: 700,
});
const showLoading = useDelayedFlag(() => loading.busy, {
  showDelay: 0,
  minVisible: 700,
});
const loadingLabel = computed(() => (showRefreshing.value ? '正在更新…' : '加载中…'));

/** Immersive mode hides the global header/footer so the page fills the viewport. */
const immersive = computed(() => ui.immersive);

function isActive(to: string): boolean {
  return to === '/' ? route.path === '/' : route.path.startsWith(to);
}

// Immersive mode is play-page only; leaving the play page restores the global chrome.
watch(
  () => route.name,
  (name, previous) => {
    if (previous === 'play' && name !== 'play') ui.clearImmersive();
  },
);

const modeLabel = computed(() => (settings.mode === 'bff' ? 'BFF 模式' : '直连模式'));
</script>

<template>
  <div class="flex min-h-screen flex-col" :class="immersive ? 'app-immersive' : ''">
    <GlobalLoadingBar :visible="showLoading" :label="loadingLabel" />

    <header v-if="!immersive" class="sticky top-0 z-30 border-b border-line bg-app">
      <div class="mx-auto flex w-full max-w-7xl items-center gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <RouterLink to="/" class="focus-ring flex items-center gap-2 rounded-xl">
          <span
            class="grid h-9 w-9 place-items-center rounded-xl bg-accent text-base font-semibold text-white shadow-glow"
          >
            果
          </span>
          <span class="text-lg font-semibold tracking-tight">
            红果短剧 <span class="text-muted">Web</span>
          </span>
        </RouterLink>

        <nav class="ml-auto flex items-center gap-1">
          <RouterLink
            v-for="item in appNav"
            :key="item.to"
            :to="item.to"
            class="focus-ring rounded-full px-3 py-1.5 text-sm font-medium transition"
            :class="
              isActive(item.to)
                ? 'bg-accent-soft text-accent-strong'
                : 'text-muted hover:bg-surface-2 hover:text-ink'
            "
          >
            {{ item.label }}
          </RouterLink>
        </nav>

        <div class="ml-auto flex items-center gap-1">
          <template v-if="!auth.isAuthenticated">
            <RouterLink
              to="/login"
              class="focus-ring rounded-full bg-accent-soft px-3 py-1.5 text-sm font-medium text-accent-strong"
            >
              登录
            </RouterLink>
            <RouterLink
              to="/register"
              class="focus-ring rounded-full px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-ink"
            >
              注册
            </RouterLink>
          </template>
          <template v-else>
            <RouterLink
              v-if="auth.isAdmin"
              to="/admin"
              class="focus-ring rounded-full px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-ink"
            >
              后台
            </RouterLink>
            <RouterLink
              to="/account"
              class="focus-ring rounded-full px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-ink"
            >
              {{ auth.user?.username }}
            </RouterLink>
            <button
              type="button"
              class="focus-ring rounded-full px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-ink"
              @click="auth.logout()"
            >
              登出
            </button>
          </template>
        </div>

        <span
          class="hidden rounded-full border border-line px-3 py-1 text-xs text-muted sm:inline-flex"
        >
          {{ modeLabel }}
        </span>
      </div>
    </header>

    <div class="flex-1">
      <RouterView v-slot="{ Component, route: currentRoute }">
        <!-- The play page is never cached: a fresh instance prevents the previous
             series/episode info from flashing on entry. All routes share
             SchemaPage, so KeepAlive's `exclude` (component name) cannot be used. -->
        <component
          v-if="currentRoute.name === 'play'"
          :is="Component"
          :key="String(currentRoute.fullPath)"
        />
        <KeepAlive v-else :max="8">
          <component :is="Component" :key="String(currentRoute.name ?? currentRoute.path)" />
        </KeepAlive>
      </RouterView>
    </div>

    <footer v-if="!immersive" class="border-t border-line py-8 text-center text-xs leading-6 text-muted">
      仅用于个人学习研究 · 不存储、不转发任何视频内容 · 内容版权归原权利方所有
      <br />
      代码以 GPL-3.0 发布，核心逻辑来源于
      <a
        class="underline decoration-dotted underline-offset-2 hover:text-ink"
        href="https://github.com/jackotom/hongguo-drama"
        target="_blank"
        rel="noreferrer"
      >
        hongguo-drama
      </a>
    </footer>

    <ToastHost />
  </div>
</template>
