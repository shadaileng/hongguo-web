import { SITE_ORIGIN } from '../constants.js';
import { HongguoError } from '../errors.js';
import type { DramaDetail, DramaSummary, Episode, EpisodeListSnapshot } from '../types.js';
import { findPlayerLoader, readRouterData } from '../util/router-data.js';
import { isRecord } from '../util/text.js';
import { isValidVid } from '../util/url.js';

function recordOf(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? (value as Record<string, unknown>) : null;
}

function countOf(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** Reads the advertised total from `episode_cnt`, `series_episode_info` or "全 N 集". */
function announcedTotalOf(detail: Record<string, unknown>): number | null {
  const info = isRecord(detail.series_episode_info) ? detail.series_episode_info : undefined;
  for (const value of [detail.episode_cnt, info?.episode_cnt, info?.episode_total_cnt]) {
    const total = Number(value);
    if (Number.isSafeInteger(total) && total > 0) return total;
  }
  const label = typeof detail.episode_right_text === 'string' ? detail.episode_right_text : '';
  const match = label.match(/(\d{1,6})\s*集/);
  if (match) {
    const total = Number(match[1]);
    if (Number.isSafeInteger(total) && total > 0) return total;
  }
  return null;
}

/**
 * Parse the public player/detail page into an ordered episode list.
 * `vid_list` index i corresponds to episode i + 1.
 */
export function parseEpisodeListHtml(html: string, seriesId: string): DramaDetail {
  const router = readRouterData(html);
  const data = findPlayerLoader(router);
  const detail = isRecord(data?.seriesDetail) ? data?.seriesDetail : undefined;
  const requested = String(seriesId);

  if (
    !data ||
    data.isSuccess === false ||
    !detail ||
    !/^\d{1,30}$/.test(String(detail.series_id ?? '')) ||
    String(detail.series_id) !== requested ||
    (data.series_id != null && String(data.series_id) !== requested)
  ) {
    throw new HongguoError('官网返回的剧集与请求不一致或缺少剧集身份', 'format', { fallback: true });
  }

  if (!Array.isArray(detail.vid_list)) {
    throw new HongguoError('官网页面未找到分集数据（vid_list）', 'format', { fallback: true });
  }

  const vids = (detail.vid_list as unknown[]).map(String);
  if (vids.some((vid) => !isValidVid(vid)) || new Set(vids).size !== vids.length) {
    throw new HongguoError('官网分集数据异常', 'format', { fallback: true });
  }
  if (vids.length === 0) {
    throw new HongguoError('官网分集列表为空', 'not-found');
  }

  const title = typeof detail.series_name === 'string' ? detail.series_name : '未命名短剧';
  const cover = typeof detail.series_cover === 'string' ? detail.series_cover : '';
  const intro = typeof detail.series_intro === 'string' ? detail.series_intro.trim() : '';
  const tags = Array.isArray(detail.tags)
    ? detail.tags.filter((tag: unknown): tag is string => typeof tag === 'string').slice(0, 12)
    : [];
  const episodeLabel =
    typeof detail.episode_right_text === 'string' ? detail.episode_right_text.trim() : '';

  const accessible = detail.accessible_episode_cnt;
  const webAccessibleEpisodes =
    accessible != null && /^\d+$/.test(String(accessible))
      ? Math.min(Number(accessible), vids.length)
      : null;

  const episodes: Episode[] = vids.map((vid, index) => ({
    vid,
    index: index + 1,
    title: '',
    seriesId: requested,
    seriesTitle: title,
    cover,
    webAvailable: webAccessibleEpisodes === null ? null : index < webAccessibleEpisodes,
  }));

  return {
    seriesId: requested,
    title,
    cover,
    intro,
    tags,
    episodeLabel,
    announcedTotal: announcedTotalOf(detail),
    total: episodes.length,
    webAccessibleEpisodes,
    episodes,
    source: 'web',
    social: {
      favoriteCount: countOf(recordOf(data?.seriesSocialInfo)?.series_favorite_count),
      likeCount: countOf(recordOf(data?.episodeSocialInfo)?.episode_like_count),
    },
    seasonGroupId:
      typeof detail.season_info?.series_group_id === 'string'
        ? detail.season_info.series_group_id
        : typeof data?.season_info?.series_group_id === 'string'
          ? data.season_info.series_group_id
          : null,
    recommendations: Array.isArray(data?.recommendationsFromSearch)
      ? data.recommendationsFromSearch
          .slice(0, 12)
          .map((item: unknown): DramaSummary | null => {
            const row = isRecord(item) ? item : {};
            const id = String(row.series_id ?? row.seriesId ?? '');
            if (!/^\d{1,30}$/.test(id)) return null;
            return {
              seriesId: id,
              title: typeof row.series_title === 'string' ? row.series_title : '未命名短剧',
              cover: typeof row.series_cover === 'string' ? row.series_cover : '',
              episodeCount: Number(row.episode_cnt) || 0,
              tags: [],
              episodeLabel: typeof row.episode_right_text === 'string' ? row.episode_right_text : '',
              completionStatus: 'unknown' as const,
              publishedAt: null,
              rank: null,
              heat: '',
              url: `${SITE_ORIGIN}/player/${id}`,
            };
          })
          .filter((item): item is DramaSummary => item !== null)
      : [],
  };
}

/**
 * Merges the signed App list into the public page result by episode number.
 * Public entries always win (their token vids are the ones the public fallback
 * endpoint accepts); App entries fill the remaining slots and are marked
 * locked. An empty or misaligned App list leaves the public result untouched.
 */
export function mergeEpisodeList(
  detail: DramaDetail,
  snapshot: EpisodeListSnapshot,
): DramaDetail {
  if (snapshot.seriesId !== detail.seriesId) return detail;
  const announced = detail.announcedTotal ?? detail.episodes.length;
  const target = Math.max(announced, detail.episodes.length);
  if (target <= detail.episodes.length) return detail;

  const publicByIndex = new Map(detail.episodes.map((episode) => [episode.index, episode]));
  const appByIndex = new Map<number, EpisodeListSnapshot['episodes'][number]>();
  for (const episode of snapshot.episodes) {
    if (episode.index < 1 || appByIndex.has(episode.index) || !isValidVid(episode.vid)) continue;
    appByIndex.set(episode.index, episode);
  }

  const episodes: Episode[] = [];
  for (let index = 1; index <= target; index += 1) {
    const published = publicByIndex.get(index);
    if (published) {
      // Keep the public token for fallback playback, but remember the numeric
      // App id so the BFF can also resolve this episode through the SDK.
      const signed = appByIndex.get(index);
      const appVid =
        signed && signed.vid !== published.vid && /^\d{1,30}$/.test(signed.vid)
          ? signed.vid
          : undefined;
      episodes.push(appVid ? { ...published, appVid } : published);
      continue;
    }
    const signed = appByIndex.get(index);
    if (!signed) continue;
    episodes.push({
      vid: signed.vid,
      index,
      title: signed.title,
      seriesId: detail.seriesId,
      seriesTitle: detail.title,
      cover: signed.cover || detail.cover,
      webAvailable: false,
      // Only the upstream `disable_play` flag means "locked". Being absent from
      // the guest list does not: those episodes may still be playable through
      // the signed App path.
      locked: signed.locked,
    });
  }

  if (episodes.length <= detail.episodes.length) return detail;
  return {
    ...detail,
    total: episodes.length,
    episodes,
    webAccessibleEpisodes: detail.webAccessibleEpisodes ?? detail.episodes.length,
  };
}

/**
 * Builds a detail entirely from the signed App list. Used when the public
 * player/detail page is unreachable (e.g. a datacenter IP served the upstream
 * anti-bot challenge) so history and autoplay still have an episode list.
 */
export function detailFromEpisodeList(snapshot: EpisodeListSnapshot): DramaDetail {
  const episodes: Episode[] = snapshot.episodes.map((entry) => ({
    vid: entry.vid,
    index: entry.index,
    title: entry.title || `第 ${entry.index} 集`,
    seriesId: snapshot.seriesId,
    seriesTitle: snapshot.title,
    cover: entry.cover || snapshot.cover,
    webAvailable: false,
    locked: entry.locked,
  }));
  const total = episodes.length;
  return {
    seriesId: snapshot.seriesId,
    title: snapshot.title || '未命名短剧',
    cover: snapshot.cover,
    intro: snapshot.intro,
    tags: [],
    episodeLabel: '',
    announcedTotal: total,
    total,
    webAccessibleEpisodes: 0,
    episodes,
    source: 'app',
    episodeListFallback: '官网详情页暂不可用，当前显示官方 App 分集列表',
  };
}

/**
 * Resolves the numeric App vid for a public token vid. Returns null when the
 * episode is unknown or no numeric alias exists.
 */
export function findAppVid(detail: DramaDetail, vid: string): string | null {
  const episode = detail.episodes.find((item) => item.vid === vid);
  if (!episode) return null;
  const candidate = episode.appVid ?? episode.vid;
  return /^\d{1,30}$/.test(candidate) ? candidate : null;
}
