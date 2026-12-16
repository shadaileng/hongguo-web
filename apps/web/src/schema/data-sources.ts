import type { DataSourceRegistry } from '@hongguo/schema';
import {
  buildRelatedGroups,
  seriesFieldsToCandidates,
  seriesStatusBadge,
  type DramaDetail,
  type SeriesCandidate,
} from '@hongguo/core';
import { pinia } from '../stores/pinia';
import { useCatalogStore } from '../stores/catalog';
import { useSearchStore } from '../stores/search';
import { useDetailStore } from '../stores/detail';
import { playEntryKey, usePlayStore } from '../stores/play';
import { useSettingsStore } from '../stores/settings';
import { useSequelStore } from '../stores/sequels';
import { getApi } from '../services/client';
import { authApi, type LibrarySyncItem } from '../services/auth-api';
import { useAuthStore } from '../stores/auth';
import { useLibraryStore, type LibraryItem } from '../stores/library';
import { sortForDisplay } from '../stores/library-merge';
import { useSchemaEditorStore } from '../stores/schema-editor';

function text(value: unknown, fallback = ''): string {
  return value === undefined || value === null ? fallback : String(value);
}

function number(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function timelineItem(row: LibrarySyncItem, kind: 'favorite' | 'history'): Record<string, unknown> {
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(String(row.payload ?? '{}')) as Record<string, unknown>;
  } catch {
    /* keep defaults for malformed payloads */
  }
  return {
    seriesId: row.seriesId,
    title: String(payload.title ?? row.seriesId),
    cover: String(payload.cover ?? ''),
    source: String(payload.source ?? ''),
    addedAt: number(payload.addedAt, row.updatedAt ?? Date.now()),
    lastEpisodeIndex: number(payload.lastEpisodeIndex, 0),
    kind,
  };
}

/** Episode metadata for a vid, shared by the data source and the detail→play hand-off. */
export function episodeAt(detail: DramaDetail, vid: string): {
  index: number;
  title: string;
  total: number;
  webAvailable: boolean | null;
} {
  const episode = detail.episodes.find((item) => item.vid === vid);
  return {
    index: episode?.index ?? 0,
    title: episode?.title ?? '',
    total: detail.total,
    webAvailable: episode?.webAvailable ?? null,
  };
}

/** Next episode for preload, shared by the data source and the hand-off. */
export function nextEpisode(detail: DramaDetail, vid: string): { vid: string; index: number } | null {
  const index = detail.episodes.findIndex((item) => item.vid === vid);
  const next = index >= 0 ? detail.episodes[index + 1] : undefined;
  return next ? { vid: next.vid, index: next.index } : null;
}

/**
 * Pick the episode the detail page's primary play button should open. A
 * positive `lastEpisodeIndex` from watch history points at the last opened
 * episode; anything else (no history, stale index, empty list) falls back to
 * the first episode. Exact resume-to-second is handled by the play page via
 * the per-vid playback position store.
 */
export function resumeEpisode(
  detail: DramaDetail,
  lastEpisodeIndex: number,
): { vid: string; index: number; label: string; resume: boolean } | null {
  const episodes = Array.isArray(detail.episodes) ? detail.episodes : [];
  const first = episodes[0];
  if (!first) return null;
  const index = Number(lastEpisodeIndex);
  const target =
    Number.isSafeInteger(index) && index > 0
      ? episodes.find((item) => item.index === index)
      : undefined;
  const episode = target ?? first;
  return {
    vid: episode.vid,
    index: episode.index || 1,
    label: target ? `继续播放第 ${episode.index} 集` : '播放第一集',
    resume: Boolean(target),
  };
}

/**
 * Named data sources referenced by page schemas. Adding a page capability means
 * registering one function here, not editing a page component.
 */
export const dataSources: DataSourceRegistry = {
  'catalog.list': (params) =>
    useCatalogStore(pinia).load({
      category: text(params.category, 'real-drama'),
      genre: text(params.genre),
      page: number(params.page, 1),
      forceRefresh: Boolean(params.forceRefresh),
      source: text(params.source, 'hongguo') as import('@hongguo/core').SourceId,
    }),

  'search.query': (params) =>
    useSearchStore(pinia).run(
      text(params.q),
      number(params.page, 1),
      text(params.source, 'hongguo') as import('@hongguo/core').SourceId,
      Boolean(params.forceRefresh),
    ),

  'detail.episodes': (params) =>
    useDetailStore(pinia).load(
      text(params.seriesId),
      text(params.source, 'hongguo') as import('@hongguo/core').SourceId,
      Boolean(params.forceRefresh),
    ),

  'detail.episodeAt': async (params) => {
    const source = text(params.source, 'hongguo') as import('@hongguo/core').SourceId;
    const detail = await useDetailStore(pinia).load(
      text(params.seriesId),
      source,
      Boolean(params.forceRefresh),
    );
    return episodeAt(detail, text(params.vid));
  },

  /**
   * Compute the next episode's vid for the preload feature. Returns `null`
   * when there is no next episode (last one in the series).
   */
  'detail.nextEpisode': async (params) => {
    const source = text(params.source, 'hongguo') as import('@hongguo/core').SourceId;
    const detail = await useDetailStore(pinia).load(
      text(params.seriesId),
      source,
      Boolean(params.forceRefresh),
    );
    return nextEpisode(detail, text(params.vid));
  },

  /**
   * Resume target for the detail page's primary play button. Reads the watch
   * history (never the per-vid position store) so the label and destination
   * stay consistent across reloads and signed-in devices. Detail loading is
   * shared with `detail.episodes` via the store's in-flight dedup.
   */
  'detail.resume': async (params) => {
    const seriesId = text(params.seriesId);
    const source = text(params.source, 'hongguo') as import('@hongguo/core').SourceId;
    const fallback = { vid: '', index: 0, label: '播放第一集', resume: false };
    if (!seriesId) return fallback;
    const history = useLibraryStore(pinia).history.find((item) => item.seriesId === seriesId);
    try {
      const detail = await useDetailStore(pinia).load(seriesId, source);
      return resumeEpisode(detail, Number(history?.lastEpisodeIndex ?? 0)) ?? fallback;
    } catch {
      // A failed detail fetch is reported by detail.episodes; keep the button usable.
      return fallback;
    }
  },

  'catalog.newReleases': async () => {
    const api = getApi();
    const items = api.listNewReleases ? await api.listNewReleases() : [];
    return { items };
  },

  'detail.sequels': async (params) => {
    const store = useSequelStore(pinia);
    const currentSeriesId = String(params?.seriesId ?? '');
    // The sequel store is global; only show results for the drama currently on
    // screen, otherwise results from a previously searched drama leak in.
    const matches = Boolean(currentSeriesId) && store.seriesId === currentSeriesId;
    const plan = matches ? store.plan : null;
    const usePlan = Boolean(plan?.success && plan.items.length);
    const toCard = (item: SeriesCandidate) => {
      // Official plan entries with 0 episodes are not yet released seasons.
      const badge =
        seriesStatusBadge(item.seriesStatus) ?? (item.episodeCount === 0 ? '预约' : null);
      return {
        seriesId: item.seriesId,
        // Official fields are display-only; grouping still uses the search title.
        title: item.displayTitle ?? item.title,
        cover: item.displayCover ?? item.cover,
        source: item.source,
        ...(item.episodeCount !== undefined ? { episodeCount: item.episodeCount } : {}),
        ...(badge ? { badge } : {}),
      };
    };
    const candidates = usePlan
      ? seriesFieldsToCandidates(plan!.items)
      : store.result?.candidates ?? [];
    const groups = matches
      ? buildRelatedGroups(
          { seriesId: store.seriesId, title: store.seriesTitle },
          candidates,
          usePlan ? null : store.fields,
        )
      : {
          related: [] as SeriesCandidate[],
          sameSeries: [] as SeriesCandidate[],
          partial: false,
        };
    const planPartial = Boolean(plan) && (!plan!.success || plan!.partial);
    return {
      loading: matches && store.loading,
      error: matches ? store.error : null,
      partial: matches && ((store.result?.partial ?? false) || groups.partial || planPartial),
      forSeries: matches ? store.seriesId : '',
      searched: matches,
      // Kept for compatibility; the page now renders related/sameSeries groups.
      items: !matches ? [] : (store.result?.results ?? []).map(toCard),
      related: groups.related.map(toCard),
      sameSeries: groups.sameSeries.map(toCard),
    };
  },

  'play.source': async (params) => {
    const source = text(params.source, 'hongguo') as import('@hongguo/core').SourceId;
    const quality = text(params.quality) || undefined;
    const vid = text(params.vid);
    const store = usePlayStore(pinia);
    const result = await store.resolve({
      seriesId: text(params.seriesId) || undefined,
      vid,
      source,
      quality,
      forceRefresh: Boolean(params.forceRefresh),
    });
    const stale = store.entries[playEntryKey(vid, source, quality)]?.stale === true;
    const seriesId = text(params.seriesId);
    if (seriesId) {
      // Load the detail so we always have the real title / cover / episodeCount,
      // independent of whether the page's `detail.episodes` data source has
      // finished loading yet (data sources run in parallel via Promise.allSettled).
      let title = text(params.title);
      let cover = text(params.cover);
      let episodeCount = number(params.episodeCount, 0);
      let lastEpisodeIndex = number(params.episodeIndex, 0);
      try {
        const detail = await useDetailStore(pinia).load(seriesId, source);
        title = title || detail.title;
        cover = cover || detail.cover;
        episodeCount = episodeCount || detail.announcedTotal || detail.total || 0;
        // The detail list is authoritative for the 1-based episode number;
        // the schema param is only a fallback when detail is unavailable.
        lastEpisodeIndex = episodeAt(detail, vid).index || lastEpisodeIndex;
      } catch {
        /* keep the caller-provided values; history is best-effort */
      }
      useLibraryStore(pinia).addHistory({
        seriesId,
        title: title || seriesId,
        cover,
        source,
        episodeCount,
        lastEpisodeIndex,
      });
    }
    return { ...result, stale };
  },

  'library.read': async (params: Record<string, unknown>) => {
    const library = useLibraryStore(pinia);
    const requested = typeof params.tab === 'string' ? params.tab : '';
    const activeTab = requested === 'favorites' || requested === 'history' ? requested : 'favorites';
    const withSource = (item: LibraryItem) => ({ ...item, source: item.tags[0] ?? '', conflict: item.conflict === true });
    const display = (items: LibraryItem[], limit: number) => sortForDisplay(items).slice(0, limit).map(withSource);
    return {
      activeTab,
      get favorites() { return { items: display(library.favorites, 100) }; },
      get history() { return { items: display(library.history, 30) }; },
    };
  },

  'library.updates': async () => {
    const library = useLibraryStore(pinia);
    const items = library.favorites.slice(0, 20).map((item) => {
      const update = library.updates[`hongguo:${item.seriesId}`]
        ?? library.updates[`${item.tags[0] ?? 'hongguo'}:${item.seriesId}`];
      return {
        seriesId: item.seriesId,
        title: item.title,
        newEpisodes: update?.newEpisodes ?? 0,
        sequels: update?.sequels ?? [],
      };
    });
    return {
      lastCheckAt: library.lastCheckAt,
      hasUpdates: items.some((item) => item.newEpisodes > 0 || item.sequels.length > 0),
      items,
    };
  },

  'auth.read': async () => {
    const auth = useAuthStore(pinia);
    // Live getters keep the schema page in sync with in-flight auth actions
    // without requiring a page reload at the start of every request.
    return {
      get status() { return auth.status; },
      get pending() { return auth.pending; },
      get user() { return auth.user; },
      get isAdmin() { return auth.isAdmin; },
      get error() { return auth.error; },
      get form() { return auth.form; },
      get setup() { return auth.setup; },
      get totp() {
        return {
          enabled: auth.user?.totpEnabled ?? false,
          available: auth.totpAvailable,
        };
      },
    };
  },

  'community.instances': async () => {
    try {
      const result = await authApi.communityInstances();
      return {
        self: result.self,
        items: result.items.map((item) => ({
          ...item,
          lastSeen: item.lastSeen ? new Date(item.lastSeen).toLocaleString() : '',
        })),
      };
    } catch {
      return { self: null, items: [] };
    }
  },

  'community.feed': async (params: Record<string, unknown>) => {
    const dataset = String(params.dataset ?? '').trim();
    const limit = number(params.limit, 50);
    try {
      return await authApi.communityFeed(dataset || undefined, limit);
    } catch {
      return { items: [] };
    }
  },

  'community.shareSettings': async () => {
    const auth = useAuthStore(pinia);
    const unavailable = { available: false, enabled: false, alias: '', favoriteEnabled: false, historyEnabled: false, items: [] };
    if (!auth.isAuthenticated) return unavailable;
    try {
      const settings = await authApi.communityShare(auth.csrfToken);
      return {
        ...settings,
        favoriteEnabled: settings.items.some((item) => item.dataset === 'library.favorite' && item.enabled),
        historyEnabled: settings.items.some((item) => item.dataset === 'library.history' && item.enabled),
      };
    } catch {
      return unavailable;
    }
  },

  'user.library.read': async (params: Record<string, unknown>) => {
    const library = useLibraryStore(pinia);
    const requested = typeof params.tab === 'string' ? params.tab : '';
    const activeTab = requested === 'favorites' || requested === 'history' ? requested : 'favorites';
    const withSource = (item: LibraryItem) => ({ ...item, source: item.tags[0] ?? '', conflict: item.conflict === true });
    const display = (items: LibraryItem[], limit: number) => sortForDisplay(items).slice(0, limit).map(withSource);
    return {
      activeTab,
      get favorites() { return { items: display(library.favorites, 100) }; },
      get history() { return { items: display(library.history, 30) }; },
    };
  },

  'admin.users': async (params: Record<string, unknown>) => {
    const auth = useAuthStore(pinia);
    if (!auth.isAdmin) {
      return {
        allowed: false,
        error: '需要管理员权限',
        items: [],
        currentUserId: '',
        library: { favorites: [], history: [] },
      };
    }
    const userId = String(params.userId ?? '').trim();
    try {
      const [{ items: users }, migrations] = await Promise.all([
        authApi.adminUsers(),
        authApi.adminMigrations(),
      ]);
      const rows = userId ? (await authApi.adminUserLibrary(userId)).items : [];
      const selected = users.find((user) => user.id === userId) ?? null;
      return {
        allowed: true,
        error: '',
        items: users.map((user) => ({ id: user.id, username: user.username, role: user.role })),
        currentUserId: auth.user?.id ?? '',
        selected,
        migrations,
        library: {
          favorites: rows.filter((row) => row.kind === 'favorite').map((row) => timelineItem(row, 'favorite')),
          history: rows.filter((row) => row.kind === 'history').map((row) => timelineItem(row, 'history')),
        },
      };
    } catch (error) {
      return {
        allowed: true,
        error: error instanceof Error ? error.message : '加载失败',
        items: [],
        currentUserId: '',
        migrations: { current: '', applied: [], pending: [] },
        library: { favorites: [], history: [] },
      };
    }
  },

  'admin.community': async () => {
    const auth = useAuthStore(pinia);
    if (!auth.isAdmin) return { allowed: false, error: '需要管理员权限', config: null };
    try {
      const config = await authApi.adminCommunityConfig();
      return {
        allowed: true,
        error: '',
        config: {
          ...config,
          seedsText: config.seeds.join(','),
          trackersText: config.trackers.join(','),
        },
      };
    } catch (error) {
      return {
        allowed: true,
        error: error instanceof Error ? error.message : '加载社区配置失败',
        config: null,
      };
    }
  },

  'editor.read': async () => {
    const editor = useSchemaEditorStore(pinia);
    return {
      pages: {
        items: ['home', 'search', 'detail', 'play', 'library', 'settings'].map((id) => ({
          value: id,
          label: id,
        })),
      },
      active: {
        id: editor.activeId,
        overridden: Boolean(editor.overrides[editor.activeId]),
        message: editor.lastMessage,
        version: editor.version,
        remoteVersion: editor.remoteVersion,
      },
      draft: editor.draft,
    };
  },

  'settings.read': async () => useSettingsStore(pinia).snapshot,
};

export async function runDataSource(
  id: string,
  params: Record<string, unknown>,
): Promise<unknown> {
  const source = dataSources[id];
  if (!source) throw new Error(`未注册的数据源：${id}`);
  return source(params);
}
