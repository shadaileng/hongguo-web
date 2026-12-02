import { createSqliteCache } from '@hongguo/core/node';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';
const origins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

const cacheDb = process.env.CACHE_DB?.trim();
const persistentCache = cacheDb ? createSqliteCache(cacheDb) : null;
if (persistentCache) console.info(`[bff] persistent cache: ${cacheDb}`);

const { app, pythonDecoder } = createApp({
  allowedOrigins: origins,
  // Enabled by default; set SIGNED_PLAYBACK_ENABLED=false to opt out.
  signedPlaybackEnabled: !['0', 'false'].includes((process.env.SIGNED_PLAYBACK_ENABLED ?? '').toLowerCase()),
  pythonDecoderEnabled: !['0', 'false'].includes((process.env.PYTHON_DECODER_ENABLED ?? '').toLowerCase()),
  pythonBin: process.env.PYTHON_BIN?.trim() || undefined,
  logLevel: (process.env.LOG_LEVEL as 'debug' | 'info' | 'warn' | 'error' | undefined) ?? 'info',
  cache: persistentCache ?? undefined,
});

const server = app.listen(port, host, () => {
  console.info(`[bff] listening on http://${host}:${port}`);
});

function shutdown(signal: string): void {
  console.info(`[bff] received ${signal}, shutting down`);
  server.close(() => {
    void pythonDecoder?.stop().finally(() => {
      persistentCache?.close();
      process.exit(0);
    });
  });
  setTimeout(() => process.exit(0), 3_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
