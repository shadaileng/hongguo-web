import type { ComputedRef } from 'vue';
import { useRouter } from 'vue-router';
import type { SchemaAction } from '@hongguo/schema';
import type { DramaDetail } from '@hongguo/core';
import { pinia } from '../stores/pinia';
import { usePlayHandoffStore } from '../stores/play-handoff';
import { useSettingsStore } from '../stores/settings';
import { useDetailStore } from '../stores/detail';
import { useLibraryStore } from '../stores/library';
import { useAuthStore } from '../stores/auth';
import { authApi, type CommunityRuntimeConfig } from '../services/auth-api';
import { useSequelStore } from '../stores/sequels';
import { useToastStore } from '../stores/toast';
import { useSchemaEditorStore } from '../stores/schema-editor';
import { useUiStore } from '../stores/ui';
import { useLoadingStore } from '../stores/loading';
import { episodeAt, nextEpisode } from './data-sources';
import { resolveValue, type ActionDispatch, type RuntimeContext } from './runtime';

function cleanQuery(query: Record<string, unknown> | undefined): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    output[key] = String(value);
  }
  return output;
}

export function useSchemaActions(
  reload: (forceRefresh?: boolean) => Promise<void>,
  ctx: ComputedRef<RuntimeContext>,
): ActionDispatch {
  const router = useRouter();
  const settings = useSettingsStore(pinia);
  const library = useLibraryStore(pinia);
  const auth = useAuthStore(pinia);
  const schemaEditor = useSchemaEditorStore(pinia);
  const toast = useToastStore(pinia);

  return (action, event, scope = {}) => {
    const list = Array.isArray(action) ? action : [action];
    for (const item of list) {
      const merged = { ...scope, event };
      switch (item.type) {
        case 'navigate': {
          const path = resolveValue<string>(item.to ?? '/', merged, ctx.value) || '/';
          const query = cleanQuery(resolveValue<Record<string, unknown>>(item.query ?? {}, merged, ctx.value));
          if (item.handoff) {
            query.from = 'detail';
            const match = /^\/play\/([^/?#]+)\/([^/?#]+)$/.exec(path);
            const detail = ctx.value.data.detail as DramaDetail | undefined;
            if (match && detail && Array.isArray(detail.episodes) && detail.episodes.length > 0) {
              const seriesId = decodeURIComponent(match[1]);
              const vid = decodeURIComponent(match[2]);
              if (detail.seriesId === seriesId) {
                usePlayHandoffStore(pinia).put(settings.source, seriesId, vid, {
                  detail,
                  episode: episodeAt(detail, vid),
                  next: nextEpisode(detail, vid),
                });
              }
            }
          }
          void router.push({ path, query });
          break;
        }
        case 'search': {
          const raw =
            typeof event === 'string'
              ? event
              : (event as { value?: unknown; q?: unknown } | undefined)?.value ??
                (event as { q?: unknown } | undefined)?.q ??
                '';
          const q = String(raw ?? '').trim();
          void router.push({ path: '/search', query: q ? { q } : {} });
          break;
        }
        case 'play': {
          const payload = event as { seriesId?: unknown; vid?: unknown } | undefined;
          const seriesId = String(payload?.seriesId ?? scope.seriesId ?? '');
          const vid = String(payload?.vid ?? '');
          if (seriesId && vid) void router.push(`/play/${seriesId}/${vid}`);
          break;
        }
        /** Play the next episode of the series currently on the play page. */
        case 'play-next': {
          void (async () => {
            const current = router.currentRoute.value;
            const params = current.params as Record<string, string>;
            const seriesId = String(params.id ?? '');
            const vid = String(params.vid ?? '');
            if (!seriesId || !vid) return;
            const settings = useSettingsStore(pinia);
            if (!settings.autoplayNext) return;
            const detailStore = useDetailStore(pinia);
            let detail: DramaDetail | undefined;
            try {
              detail = await detailStore.load(seriesId, settings.source);
            } catch {
              // The 30s store TTL makes autoplay refetch detail on every episode.
              // A transient upstream failure must not break the chain: the
              // session cache still holds the authoritative episode list.
              detail = detailStore.peek(seriesId, settings.source) ?? undefined;
            }
            if (!detail) {
              toast.info('当前分集信息不可用，请稍后重试');
              return;
            }
            const index = detail.episodes.findIndex((item) => item.vid === vid);
            // A missing current episode must never resolve to episodes[0]:
            // a degraded 5-episode list would send the viewer back to episode 1.
            if (index < 0) {
              toast.info('当前分集信息不可用，请返回详情重新进入');
              return;
            }
            const next = detail.episodes[index + 1];
            if (!next) {
              toast.info('已经是最后一集');
              return;
            }
            const nextSeriesId = next.seriesId ?? seriesId;
            usePlayHandoffStore(pinia).put(settings.source, nextSeriesId, next.vid, {
              detail,
              episode: episodeAt(detail, next.vid),
              next: nextEpisode(detail, next.vid),
            });
            await router.push({
              path: `/play/${nextSeriesId}/${next.vid}`,
              query: { from: 'autoplay' },
            });
          })();
          break;
        }
        case 'set': {
          const value = resolveValue(item.value, merged, ctx.value);
          settings.setPath(item.key ?? '', value);
          break;
        }
        case 'remove-history': {
          const payload = event as { seriesId?: unknown } | undefined;
          const seriesId = String(payload?.seriesId ?? scope.seriesId ?? '');
          if (!seriesId) break;
          library.removeHistory(seriesId);
          toast.success('已移除历史记录');
          void reload();
          break;
        }
        case 'remove-favorite': {
          const payload = event as { seriesId?: unknown } | undefined;
          const seriesId = String(payload?.seriesId ?? scope.seriesId ?? '');
          if (!seriesId) break;
          library.removeFavorite(seriesId);
          toast.success('已取消收藏');
          void reload();
          break;
        }
        case 'refresh':
          void reload(true);
          break;
        case 'favorite': {
          const seriesId = String(resolveValue(item.to, merged, ctx.value) ?? '');
          if (!seriesId) break;
          const payload = resolveValue<Record<string, unknown>>(item.query ?? {}, merged, ctx.value);
          const existed = library.favorites.some((item) => item.seriesId === seriesId);
          library.toggleFavorite({
            seriesId,
            title: String(payload.title ?? ''),
            cover: String(payload.cover ?? ''),
            source: settings.source,
          });
          toast.success(existed ? '已取消收藏' : '已加入收藏');
          break;
        }
        case 'find-sequels': {
          const payload = resolveValue<Record<string, unknown>>(item.query ?? {}, merged, ctx.value);
          const seriesId = String(payload.seriesId ?? scope.seriesId ?? '');
          const title = String(payload.title ?? '');
          if (seriesId && title) {
            const store = useSequelStore(pinia);
            // Show immediate feedback before the network request starts.
            store.seriesId = seriesId;
            store.loading = true;
            store.error = null;
            store.result = null;
            void reload();
            void store
              .find(seriesId, title, settings.source)
              .then(() => {
                const count = store.result?.results.length ?? 0;
                if (store.error) toast.error(store.error);
                else if (count === 0) toast.info('未找到同系列后续季');
                else if (store.result?.partial) toast.info(`找到 ${count} 个后续季，部分补搜未完成`);
                else toast.success(`找到 ${count} 个后续季`);
              })
              .finally(() => reload());
          }
          break;
        }
        case 'check-updates': {
          const force = resolveValue<Record<string, unknown>>(item.query ?? {}, merged, ctx.value).force === true;
          void library
            .checkUpdates(force)
            .then((summary) => {
              if (summary.updated === 0 && summary.sequels === 0) toast.info('暂无更新');
              else toast.success(`发现 ${summary.updated} 部更新、${summary.sequels} 个新季`);
            })
            .catch(() => toast.error('更新检查失败'))
            .finally(() => reload());
          break;
        }
        case 'select-schema': {
          const id = String(resolveValue(item.to, merged, ctx.value) ?? '');
          if (id) {
            schemaEditor.select(id);
            void reload();
          }
          break;
        }
        case 'draft-schema': {
          const raw = typeof event === 'string' ? event : (event as { value?: unknown })?.value;
          schemaEditor.setDraft(String(raw ?? ''));
          break;
        }
        case 'save-schema': {
          schemaEditor.save(schemaEditor.activeId, schemaEditor.draft);
          toast.success('页面布局已保存');
          void reload();
          break;
        }
        case 'reset-schema': {
          schemaEditor.remove(schemaEditor.activeId);
          schemaEditor.select(schemaEditor.activeId);
          toast.info('已恢复默认页面布局');
          void reload();
          break;
        }
        case 'load-schema-remote': {
          const raw = resolveValue(item.to, merged, ctx.value);
          void schemaEditor
            .loadRemote(String(raw ?? ''))
            .then((ok) => {
              if (ok) toast.success('远程页面已加载');
              else toast.error('远程页面加载失败');
            })
            .finally(() => reload());
          break;
        }
        case 'set-auth': {
          const key = String(item.key ?? '');
          const value = resolveValue(item.value, merged, ctx.value);
          auth.setField(key, value);
          break;
        }
        case 'register': {
          if (auth.pending) break;
          void auth
            .register()
            .then(() => {
              toast.success('注册成功，已自动登录');
              void reload();
              void router.push('/account');
            })
            .catch((error: unknown) => toast.error(error instanceof Error ? error.message : '注册失败'));
          break;
        }
        case 'login': {
          if (auth.pending) break;
          const method = item.method === 'totp' ? 'totp' : 'password';
          void auth
            .login(method)
            .then(() => {
              toast.success('登录成功');
              void reload();
              void router.push('/account');
            })
            .catch((error: unknown) => toast.error(error instanceof Error ? error.message : '登录失败'));
          break;
        }
        case 'logout': {
          void auth
            .logout()
            .then(() => {
              toast.info('已退出登录');
              void reload();
              void router.push('/login');
            })
            .catch(() => toast.error('退出失败'));
          break;
        }
        case 'sync-library': {
          void library
            .syncFromCloud(true)
            .then(() => {
              if (library.pendingChanges.length) toast.error('部分变更尚未同步，已保留在本地，将在下次进入时重试');
              else toast.success('已同步收藏与历史');
            })
            .catch((error: unknown) => toast.error(error instanceof Error ? error.message : '同步失败'));
          break;
        }
        case 'totp-setup': {
          void auth
            .setupTotp()
            .then(() => toast.success('已生成密钥，请用 Authenticator 扫描并输入动态码'))
            .catch((error: unknown) => toast.error(error instanceof Error ? error.message : '生成失败'));
          break;
        }
        case 'totp-enable': {
          if (auth.pending) break;
          void auth
            .enableTotp(auth.form.code.trim())
            .then(() => {
              toast.success('TOTP 登录已启用');
              void reload();
            })
            .catch((error: unknown) => toast.error(error instanceof Error ? error.message : '启用失败'));
          break;
        }
        case 'totp-disable': {
          void auth
            .disableTotp()
            .then(() => {
              toast.info('TOTP 登录已关闭');
              void reload();
            })
            .catch((error: unknown) => toast.error(error instanceof Error ? error.message : '关闭失败'));
          break;
        }
        case 'run-migrations': {
          void authApi
            .runMigrations(auth.csrfToken)
            .then((result) => {
              if (result.applied.length) toast.success(`已执行 ${result.applied.length} 条迁移`);
              else toast.info('没有待执行的迁移');
              void reload();
            })
            .catch((error: unknown) => toast.error(error instanceof Error ? error.message : '迁移失败'));
          break;
        }
        case 'admin-delete-user': {
          const payload = event as { id?: unknown; userId?: unknown; username?: unknown } | undefined;
          const query = resolveValue<Record<string, unknown>>(item.query ?? {}, merged, ctx.value);
          const userId = String(
            resolveValue(item.to, merged, ctx.value) ?? payload?.id ?? payload?.userId ?? query.userId ?? '',
          );
          if (!userId) break;
          if (userId === auth.user?.id) {
            toast.error('不能删除当前登录账号');
            break;
          }
          const label = String(payload?.username ?? query.username ?? userId);
          if (!window.confirm(`确定删除用户「${label}」及其收藏、历史吗？`)) break;
          const loading = useLoadingStore(pinia);
          void loading.track(async () => {
            try {
              await authApi.adminDeleteUser(userId, auth.csrfToken);
              toast.success('已删除用户');
              void router.push('/admin');
              await reload();
            } catch (error) {
              toast.error(error instanceof Error ? error.message : '删除用户失败');
            }
          });
          break;
        }
        case 'admin-remove': {
          const payload = event as { seriesId?: unknown; kind?: unknown } | undefined;
          const seriesId = String(resolveValue(item.to, merged, ctx.value) ?? payload?.seriesId ?? '');
          const query = resolveValue<Record<string, unknown>>(item.query ?? {}, merged, ctx.value);
          const userId = String(query.userId ?? '');
          const kind = String(query.kind ?? payload?.kind ?? '');
          if (!seriesId || !userId || (kind !== 'favorite' && kind !== 'history')) break;
          void authApi
            .adminDelete(userId, kind, seriesId, auth.csrfToken)
            .then(() => {
              toast.success('已删除该用户记录');
              void reload();
            })
            .catch((error: unknown) => toast.error(error instanceof Error ? error.message : '删除失败'));
          break;
        }
        case 'community-consent': {
          const query = resolveValue<Record<string, unknown>>(item.query ?? {}, merged, ctx.value);
          const dataset = String(query.dataset ?? '');
          if (dataset !== 'library.favorite' && dataset !== 'library.history') break;
          const rawValue = resolveValue(item.value, merged, ctx.value);
          const enabled = Boolean(rawValue ?? (event as { value?: unknown } | undefined)?.value);
          const data = ctx.value.data as Record<string, unknown>;
          const settings = data.communityShare as Record<string, unknown> | undefined;
          const alias = String(settings?.alias ?? '');
          void authApi
            .communityConsent(dataset, enabled, enabled ? 'all' : 'off', alias, auth.csrfToken)
            .then(() => toast.success(enabled ? '已开启社区共享' : '已关闭社区共享'))
            .catch((error: unknown) => toast.error(error instanceof Error ? error.message : '共享设置失败'))
            .finally(() => void reload());
          break;
        }
        case 'community-alias': {
          const value = resolveValue(item.value, merged, ctx.value) ?? (event as { value?: unknown } | undefined)?.value;
          const alias = String(value ?? '').trim().slice(0, 40);
          void authApi
            .communityAlias(alias, auth.csrfToken)
            .then(() => toast.success('社区昵称已更新'))
            .catch((error: unknown) => toast.error(error instanceof Error ? error.message : '昵称更新失败'))
            .finally(() => void reload());
          break;
        }
        case 'community-revoke': {
          const query = resolveValue<Record<string, unknown>>(item.query ?? {}, merged, ctx.value);
          const dataset = String(query.dataset ?? '');
          if (dataset !== 'library.favorite' && dataset !== 'library.history') break;
          void authApi
            .communityRevoke(dataset, auth.csrfToken)
            .then(() => toast.success('已撤销社区共享'))
            .catch((error: unknown) => toast.error(error instanceof Error ? error.message : '撤销失败'))
            .finally(() => void reload());
          break;
        }
        case 'save-community-config': {
          if (!auth.isAdmin) break;
          const key = String(item.key ?? '');
          const raw = resolveValue(item.value, merged, ctx.value) ?? (event as { value?: unknown } | undefined)?.value;
          const data = ctx.value.data as Record<string, unknown>;
          const community = data.community as Record<string, unknown> | undefined;
          const current = community?.config as Record<string, unknown> | undefined;
          const { seedsText: _seedsText, trackersText: _trackersText, ...base } = current ?? {};
          const patch: Record<string, unknown> = { ...base };
          if (key === 'enabled') patch.enabled = Boolean(raw);
          else if (key === 'seeds') {
            patch.seeds = String(raw ?? '')
              .split(',')
              .map((value) => value.trim())
              .filter(Boolean);
          } else if (key === 'trackers') {
            patch.trackers = String(raw ?? '')
              .split(',')
              .map((value) => value.trim())
              .filter(Boolean);
          } else if (key === 'trackersUrl') patch.trackersUrl = String(raw ?? '').trim();
          else if (key === 'publicBaseUrl') patch.publicBaseUrl = String(raw ?? '').trim();
          else if (key === 'gossipIntervalMs' || key === 'publishIntervalMs') {
            patch[key] = Number(raw);
          }
          void authApi
            .saveCommunityConfig(patch as Partial<CommunityRuntimeConfig>, auth.csrfToken)
            .then(() => toast.success('社区配置已更新'))
            .catch((error: unknown) => toast.error(error instanceof Error ? error.message : '配置保存失败'))
            .finally(() => void reload());
          break;
        }
        case 'back':
          router.back();
          break;
        /**
         * Toggle "web fullscreen" — an immersive mode that hides the global
         * header/footer/background so the current page (play page) fills the
         * whole browser viewport. This is NOT the browser Fullscreen API
         * (which would occupy the physical display); the user stays in the tab
         * and can keep operating the episode picker / speed / auto-continue.
         */
        case 'toggle-fullscreen': {
          const ui = useUiStore(pinia);
          ui.toggleImmersive();
          toast[ui.immersive ? 'success' : 'info'](
            ui.immersive ? '已进入网页全屏（沉浸模式）' : '已退出网页全屏',
          );
          break;
        }
      }
    }
  };
}
