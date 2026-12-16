import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  EXTERNAL_SOURCE_HOSTS,
  SITE_ORIGIN,
  HongguoError,
  createConsoleLogger,
  createNodeHongguoClient,
  parseLogLevel,
  type CachePort,
  type CatalogQuery,
  type DetailQuery,
  type HongguoApi,
  type HongguoErrorKind,
  type LogLevel,
  type PlayQuery,
  type SearchQuery,
} from '@hongguo/core/node';
import { SCHEMA_VERSION, pageSchemas } from '@hongguo/schema';
import { createSignedPlaybackBridge } from './signed-playback.js';
import { createCommunityModule, type CommunityModule, type CommunityNetworkPort } from './community/index.js';
import { createCommunityBridge } from './community-bridge.js';
import type { PythonDecoder } from './python-decoder.js';
import { MigrationError } from './migrations.js';
import { AuthError, createUserModule, type UserModule } from './user/index.js';

/** HTTP status per upstream error kind; anything unmapped falls back to 502. */
const ERROR_STATUS: Partial<Record<HongguoErrorKind, number>> = {
  input: 400,
  blocked: 400,
  'not-found': 404,
  'preview-only': 409,
  timeout: 504,
  upstream: 502,
  format: 502,
};

export interface AppOptions {
  api?: HongguoApi;
  allowedOrigins?: string[];
  enableRateLimit?: boolean;
  signedPlaybackEnabled?: boolean;
  /** Retry the whole play chain once on transient total failure (default true). */
  playRetryEnabled?: boolean;
  pythonDecoderEnabled?: boolean;
  pythonBin?: string;
  cache?: CachePort;
  /** Log level for the BFF console logger (default `info`). */
  logLevel?: LogLevel;
  /** User module database file; defaults to `USER_DB` or in-memory. */
  userDb?: string;
  /** AES key source for TOTP secrets; TOTP login is disabled when absent. */
  authSecret?: string;
  /** Disable the whole user module with `AUTH_ENABLED=false`. */
  authEnabled?: boolean;
  /** Disable public registration with `ALLOW_REGISTRATION=false`. */
  allowRegistration?: boolean;
  /** Community module is opt-in; defaults to `COMMUNITY_ENABLED`. */
  communityEnabled?: boolean;
  communityDb?: string;
  communitySeeds?: string[];
  communityTrackers?: string[];
  communityTrackersUrl?: string;
  communityNetwork?: CommunityNetworkPort;
  communityBaseUrl?: string;
  communityInstanceId?: string;
  communityGossipIntervalMs?: number;
  communityPublishIntervalMs?: number;
}

export interface AppContext {
  app: express.Express;
  api: HongguoApi;
  pythonDecoder?: PythonDecoder;
  user?: UserModule;
  community?: CommunityModule;
}

const logger = createConsoleLogger('[bff]');

function asyncHandler(
  handler: (req: Request, res: Response) => Promise<void>,
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}

function flag(value: unknown): boolean {
  return value === '1' || value === 'true';
}

/** Env flags default to `fallback`; only explicit 0/false turn them off. */
function envFlag(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  if (value === '0' || value === 'false') return false;
  if (value === '1' || value === 'true') return true;
  return fallback;
}

function parseSeeds(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function defaultCommunityDb(): string {
  return existsSync('/data')
    ? '/data/community.sqlite'
    : path.resolve(process.cwd(), 'data/community.sqlite');
}

/**
 * Strong ETag + conditional-request middleware for the JSON API.
 *
 * Express 4 does not export its internal `etag` helper, so we roll a thin one
 * that hashes the response body into a strong ETag (`W/"<hash>"`). When the
 * client sends `If-None-Match` and it matches, we short-circuit with a 304
 * (no body) — the browser / Vite dev / BffClient can reuse their cached copy.
 *
 * The hash runs after the handler has set the body (via `res.json`), but
 * before the body is flushed, by wrapping `res.send`. This is the same
 * approach `express` itself uses internally.
 */
function etagMiddleware(): express.RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    // Private user data must never be cached or compared by a shared ETag.
    if (/^\/api\/(auth|me|admin)\//.test(req.path)) {
      next();
      return;
    }
    const originalSend = res.send.bind(res);
    res.send = function send(this: Response, body?: unknown): Response {
      const contentType = String(res.getHeader('content-type') ?? '');
      const isCacheable =
        (contentType.includes('application/json') || contentType.includes('text/')) &&
        typeof body === 'string';
      if (isCacheable && body && body.length > 0 && !res.getHeader('etag')) {
        const hash = createHash('sha1').update(body).digest('hex').slice(0, 27);
        const etag = `"${hash}"`;
        res.setHeader('ETag', etag);
        const ifNoneMatch = String(req.headers['if-none-match'] ?? '');
        if (ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch === `W/${etag}` || ifNoneMatch === '*')) {
          res.status(304);
          res.end();
          return res;
        }
      }
      return originalSend(body);
    };
    next();
  };
}

function rateLimiter(windowMs = 60_000, max = 180) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = req.ip ?? 'unknown';
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > max) {
      res.status(429).json({ error: { message: '请求过于频繁，请稍后重试', kind: 'upstream' } });
      return;
    }
    next();
  };
}

export async function createApp(options: AppOptions = {}): Promise<AppContext> {
  const logger = createConsoleLogger('[bff]', {
    level: parseLogLevel(process.env.LOG_LEVEL, options.logLevel ?? 'info'),
    timestamp: 'iso',
  });
  const signed = createSignedPlaybackBridge({
    enabled: options.signedPlaybackEnabled !== false,
    warn: (message) => logger.warn(message),
    debug: (message) => logger.debug(message),
    pythonDecoderEnabled: options.pythonDecoderEnabled,
    pythonBin: options.pythonBin,
    playRetryEnabled:
      options.playRetryEnabled !== false &&
      envFlag(process.env.PLAY_RETRY_ENABLED, true),
  });
  const baseApi =
    options.api ??
    createNodeHongguoClient({
      logger,
      cache: options.cache,
      allowedHosts: [new URL(SITE_ORIGIN).hostname, ...EXTERNAL_SOURCE_HOSTS],
      episodeListPort: signed.episodeListPort,
    });
  const api = signed.wrap(baseApi);
  const user = await createUserModule({
    dbFile: options.userDb ?? process.env.USER_DB ?? ':memory:',
    authSecret: options.authSecret ?? process.env.AUTH_SECRET,
    enabled: options.authEnabled !== false && envFlag(process.env.AUTH_ENABLED, true),
    allowRegistration: options.allowRegistration !== false && envFlag(process.env.ALLOW_REGISTRATION, true),
  });
  const bridge = createCommunityBridge(user ?? null);
  const communityEnabled = options.communityEnabled ?? envFlag(process.env.COMMUNITY_ENABLED, false);
  const community = createCommunityModule({
    enabled: communityEnabled,
    dbFile: options.communityDb ?? process.env.COMMUNITY_DB ?? defaultCommunityDb(),
    authSecret: options.authSecret ?? process.env.AUTH_SECRET,
    appVersion: process.env.APP_VERSION ?? '0.31.3',
    schemaVersion: SCHEMA_VERSION,
    instanceId: options.communityInstanceId ?? process.env.COMMUNITY_INSTANCE_ID,
    publicBaseUrl: options.communityBaseUrl ?? process.env.COMMUNITY_BASE_URL,
    seeds: options.communitySeeds ?? parseSeeds(process.env.COMMUNITY_SEEDS),
    trackers: options.communityTrackers ?? parseSeeds(process.env.COMMUNITY_TRACKERS),
    trackersUrl: options.communityTrackersUrl ?? process.env.COMMUNITY_TRACKERS_URL,
    network: options.communityNetwork,
    gossipIntervalMs: options.communityGossipIntervalMs ?? 300_000,
    publishIntervalMs: options.communityPublishIntervalMs ?? 300_000,
    maxPeers: 100,
    recordTtlMs: 604_800_000,
    logger,
    ...bridge,
  });
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: options.allowedOrigins && options.allowedOrigins.length > 0 ? options.allowedOrigins : true,
      methods: ['GET', 'POST', 'OPTIONS', 'DELETE'],
      credentials: true,
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(community.wellKnownRouter);
  if (user) app.use(user.attachUser);
  app.use(express.json({ limit: '32kb' }));
  // Strong ETags + conditional requests (If-None-Match → 304) on every JSON
  // response. Combined with the per-route Cache-Control headers below, this is
  // what makes the cache actually useful: re-entering a page within the TTL
  // hits the 304 path instead of re-resolving the upstream.
  app.use(etagMiddleware());

  // Range-capable decrypting media proxy. Registered before the API router so
  // media downloads are not counted by the JSON API rate limiter.
  if (signed.mediaProxy) {
    app.get(
      '/api/media/:token',
      asyncHandler(async (req, res) => {
        const response = await signed.mediaProxy!.serve(
          String(req.params.token ?? ''),
          req.headers.range ? String(req.headers.range) : undefined,
        );
        for (const [name, value] of Object.entries(response.headers)) res.setHeader(name, value);
        res.status(response.status).end(response.body);
      }),
    );
  }

  const apiRouter = express.Router();
  if (options.enableRateLimit !== false) apiRouter.use(rateLimiter());

  apiRouter.get('/health', (_req, res) => {
    res.json({ ok: true, mode: 'bff', time: new Date().toISOString() });
  });

  apiRouter.get('/config', (_req, res) => {
    res.json({
      mode: 'bff',
      site: 'hongguoduanju.com',
      categories: ['real-drama', 'comic-drama', 'ai-drama'],
      rankings: ['hot-drama', 'hot-real-drama', 'hot-comic-drama', 'hot-ai-drama'],
      signedPlayback: signed.enabled,
      pythonDecoder: signed.pythonDecoder?.enabled ?? false,
      auth: Boolean(user),
      totp: user?.totpAvailable ?? false,
      community: community.config().enabled,
    });
  });

  apiRouter.get('/schemas', (_req, res) => {
    res.json({ version: SCHEMA_VERSION, pages: pageSchemas });
  });

  // Conditional requests: express.etag() emits a strong ETag for every JSON body,
  // so clients (browsers, Vite dev, or any BffClient) can send If-None-Match and
  // the server short-circuits to a 304 (no body) when unchanged. This is what
  // actually makes Cache-Control meaningful: re-entering a page within the TTL
  // hits the 304 path instead of re-resolving the upstream.
  //
  // Cache-Control is set per-route. The static /health + /config are tiny and
  // idempotent; the data routes are cacheable for 30s with a 5-minute stale
  // window so a re-fetch during the stale window is served from cache and the
  // refresh happens in the background (stale-while-revalidate). The media
  // proxy is NOT cached here (its Range + decryption lifecycle is managed by
  // signed.mediaProxy and its own headers).
  const cacheable = (maxAgeS: number, staleS: number): express.RequestHandler =>
    (_req, res, next) => {
      res.setHeader(
        'Cache-Control',
        `public, max-age=${maxAgeS}, stale-while-revalidate=${staleS}`,
      );
      next();
    };

  apiRouter.get('/catalog', cacheable(30, 300), asyncHandler(async (req, res) => {
    const category = String(req.query.category ?? 'real-drama');
    const genre = String(req.query.genre ?? '');
    const page = Number(req.query.page ?? 1);
    const source = req.query.source ? String(req.query.source) : undefined;
    const result = await api.listCatalog({
      category,
      genre,
      page,
      source: source as CatalogQuery['source'],
      forceRefresh: flag(req.query.refresh),
    });
    res.json(result);
  }));

  apiRouter.get('/search', cacheable(30, 300), asyncHandler(async (req, res) => {
    const keyword = String(req.query.q ?? '').trim();
    if (!keyword) {
      throw new HongguoError('缺少搜索关键词 q', 'input');
    }
    const page = Number(req.query.page ?? 1);
    const source = req.query.source ? String(req.query.source) : undefined;
    const result = await api.search(keyword, {
      page,
      source: source as SearchQuery['source'],
      forceRefresh: flag(req.query.refresh),
    });
    res.json(result);
  }));

  apiRouter.get('/detail/:seriesId', cacheable(30, 300), asyncHandler(async (req, res) => {
    const result = await api.getDetail(String(req.params.seriesId ?? ''), {
      source: req.query.source ? String(req.query.source) as DetailQuery['source'] : undefined,
      forceRefresh: flag(req.query.refresh),
    });
    res.json(result);
  }));

  apiRouter.get('/new-releases', cacheable(30, 300), asyncHandler(async (_req, res) => {
    res.json(api.listNewReleases ? await api.listNewReleases() : []);
  }));

  apiRouter.get('/suggest', cacheable(30, 300), asyncHandler(async (req, res) => {
    const query = String(req.query.q ?? '').trim();
    if (!query) {
      res.json([]);
      return;
    }
    if (!api.suggest) {
      res.json([]);
      return;
    }
    res.json(await api.suggest(query));
  }));

  apiRouter.get('/series/search', cacheable(30, 300), asyncHandler(async (req, res) => {
    const keyword = String(req.query.q ?? '').trim();
    if (!keyword) throw new HongguoError('缺少搜索关键词 q', 'input');
    const afterSeason = req.query.afterSeason ? Number(req.query.afterSeason) : undefined;
    if (!api.searchSeries) throw new HongguoError('当前模式不支持续作搜索', 'not-found');
    const result = await api.searchSeries(keyword, {
      afterSeason: Number.isSafeInteger(afterSeason) ? afterSeason ?? undefined : undefined,
      page: Number(req.query.page ?? 1),
      source: req.query.source ? String(req.query.source) as SearchQuery['source'] : undefined,
      forceRefresh: flag(req.query.refresh),
    });
    res.json(result);
  }));

  apiRouter.get('/series/sequels/:seriesId', cacheable(30, 300), asyncHandler(async (req, res) => {
    const seriesId = String(req.params.seriesId ?? '');
    const title = String(req.query.title ?? '');
    if (!seriesId || !title) throw new HongguoError('缺少剧集 ID 或剧名', 'input');
    if (!api.findSequels) throw new HongguoError('当前模式不支持续作搜索', 'not-found');
    const result = await api.findSequels(
      { seriesId, title },
      {
        query: {
          source: req.query.source ? String(req.query.source) as SearchQuery['source'] : undefined,
          forceRefresh: flag(req.query.refresh),
        },
      },
    );
    res.json(result);
  }));

  apiRouter.post('/series/related', asyncHandler(async (req, res) => {
    if (!api.fetchSeriesFields) {
      throw new HongguoError('当前模式不支持官方同系列字段查询', 'not-found');
    }
    const seriesId = String(req.body?.seriesId ?? '').trim();
    const candidateIds = Array.isArray(req.body?.candidateIds)
      ? req.body.candidateIds.map((id: unknown) => String(id ?? ''))
      : [];
    if (!/^\d{1,30}$/.test(seriesId)) throw new HongguoError('缺少有效的剧集 ID', 'input');
    res.json(await api.fetchSeriesFields({ seriesId, candidateIds }));
  }));

  apiRouter.get('/series/plan/:seriesId', cacheable(30, 300), asyncHandler(async (req, res) => {
    if (!api.listSeriesPlan) {
      throw new HongguoError('当前模式不支持官方系列剧列表', 'not-found');
    }
    res.json(await api.listSeriesPlan(String(req.params.seriesId ?? '')));
  }));

  apiRouter.get('/play', cacheable(30, 300), asyncHandler(async (req, res) => {
    const vid = String(req.query.vid ?? '').trim();
    if (!vid) throw new HongguoError('缺少分集视频 ID vid', 'input');
    const seriesId = req.query.seriesId ? String(req.query.seriesId) : undefined;
    const quality = req.query.quality ? String(req.query.quality) : undefined;
    const result = await api.getPlaySource({
      vid,
      seriesId,
      quality,
      source: req.query.source ? String(req.query.source) as PlayQuery['source'] : undefined,
      forceRefresh: flag(req.query.refresh),
    });
    res.json(result);
  }));

  if (user) {
    apiRouter.use('/auth', user.authRouter);
    apiRouter.use('/me', user.meRouter);
    apiRouter.use('/admin', user.adminRouter);
  }

  apiRouter.use('/community', community.router);
  apiRouter.use('/me', community.meRouter);
  apiRouter.use('/admin', community.adminRouter);

  app.use('/api', apiRouter);

  // Serve the built web app when present (single-process deployment).
  const webDist = path.resolve(fileURLToPath(new URL('../../web/dist', import.meta.url)));
  if (existsSync(webDist)) {
    app.use(express.static(webDist, { index: false, maxAge: '0', etag: true }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  app.use((req, res) => {
    res.status(404).json({ error: { message: `未找到接口：${req.path}`, kind: 'not-found' } });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof AuthError) {
      res.status(error.status).json({ error: { message: error.message, kind: error.code } });
      return;
    }
    if (error instanceof MigrationError) {
      res.status(500).json({
        error: { message: error.message, kind: 'migration-failed', migrationId: error.migrationId },
      });
      return;
    }
    const normalized =
      error instanceof HongguoError
        ? error
        : new HongguoError(
            error instanceof Error ? error.message : '服务器内部错误',
            'upstream',
            { cause: error },
          );
    const status = ERROR_STATUS[normalized.kind] ?? 502;
    if (status >= 500) logger.warn(`${normalized.kind}: ${normalized.message}`);
    res.status(status).json({
      error: {
        message: normalized.message,
        kind: normalized.kind,
        retryable: normalized.retryable,
      },
    });
  });

  return {
    app,
    api,
    pythonDecoder: signed.pythonDecoder,
    user: user ?? undefined,
    community,
  };
}
