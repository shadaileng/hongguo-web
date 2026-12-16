import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { createSqliteCache } from '@hongguo/core/node';
import { createApp } from './app.js';
import { loadEnvFiles } from './env.js';

loadEnvFiles();

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';
const origins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

const cacheDb = process.env.CACHE_DB?.trim();
const persistentCache = cacheDb ? createSqliteCache(cacheDb) : null;
if (persistentCache) console.info(`[bff] persistent cache: ${cacheDb}`);

const communityDb =
  process.env.COMMUNITY_DB?.trim() ||
  (existsSync('/data') ? '/data/community.sqlite' : path.resolve(process.cwd(), 'data/community.sqlite'));
if (communityDb !== ':memory:') mkdirSync(path.dirname(communityDb), { recursive: true });

const userDb =
  process.env.USER_DB?.trim() ||
  (existsSync('/data') ? '/data/user.sqlite' : path.resolve(process.cwd(), 'data/user.sqlite'));
if (userDb !== ':memory:') mkdirSync(path.dirname(userDb), { recursive: true });

const { app, pythonDecoder, user, community } = await createApp({
  allowedOrigins: origins,
  // Enabled by default; set SIGNED_PLAYBACK_ENABLED=false to opt out.
  signedPlaybackEnabled: !['0', 'false'].includes((process.env.SIGNED_PLAYBACK_ENABLED ?? '').toLowerCase()),
  pythonDecoderEnabled: !['0', 'false'].includes((process.env.PYTHON_DECODER_ENABLED ?? '').toLowerCase()),
  pythonBin: process.env.PYTHON_BIN?.trim() || undefined,
  logLevel: (process.env.LOG_LEVEL as 'debug' | 'info' | 'warn' | 'error' | undefined) ?? 'info',
  cache: persistentCache ?? undefined,
  userDb,
  authSecret: process.env.AUTH_SECRET?.trim() || undefined,
  communityDb,
  communityBaseUrl: process.env.COMMUNITY_BASE_URL?.trim() || undefined,
  communityInstanceId: process.env.COMMUNITY_INSTANCE_ID?.trim() || undefined,
  communitySeeds: (process.env.COMMUNITY_SEEDS ?? '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean),
});

const server = app.listen(port, host, () => {
  console.info(`[bff] listening on http://${host}:${port}`);
});

function shutdown(signal: string): void {
  console.info(`[bff] received ${signal}, shutting down`);
  server.close(() => {
    void pythonDecoder?.stop().finally(() => {
      community?.close();
      user?.close();
      persistentCache?.close();
      process.exit(0);
    });
  });
  setTimeout(() => process.exit(0), 3_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
