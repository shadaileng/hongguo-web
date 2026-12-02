import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LOG_LEVELS,
  createConsoleLogger,
  parseLogLevel,
  silentLogger,
  type LogLevel,
} from '../src/logger.js';

/** Captures console output without actually writing to stdout. */
function capture(handler: (level: LogLevel, args: unknown[]) => void) {
  const originals = {
    debug: console.debug,
    info: console.info,
    warn: console.warn,
    error: console.error,
  };
  const emit = (level: LogLevel) => (...args: unknown[]) => handler(level, args);
  console.debug = emit('debug');
  console.info = emit('info');
  console.warn = emit('warn');
  console.error = emit('error');
  return {
    stop() {
      console.debug = originals.debug;
      console.info = originals.info;
      console.warn = originals.warn;
      console.error = originals.error;
    },
  };
}

test('parseLogLevel accepts case-insensitive values and falls back on garbage', () => {
  assert.equal(parseLogLevel('DEBUG'), 'debug');
  assert.equal(parseLogLevel('Info'), 'info');
  assert.equal(parseLogLevel('WARN'), 'warn');
  assert.equal(parseLogLevel('ERROR'), 'error');
  assert.equal(parseLogLevel('bogus'), 'info');
  assert.equal(parseLogLevel(undefined), 'info');
  assert.equal(parseLogLevel('', 'debug'), 'debug');
  assert.equal(parseLogLevel('nonsense', 'debug'), 'debug');
  assert.deepEqual([...LOG_LEVELS], ['debug', 'info', 'warn', 'error']);
});

test('createConsoleLogger filters below the threshold and keeps above it', () => {
  const seen: Array<{ level: string; args: unknown[] }> = [];
  const guard = capture((level, args) => seen.push({ level, args }));
  try {
    const logger = createConsoleLogger('[t]', { level: 'warn', timestamp: 'iso' });
    logger.debug('hidden-debug');
    logger.info('hidden-info');
    logger.warn('shown-warn');
    logger.error('shown-error');
    assert.equal(seen.length, 2, 'only warn+error pass the threshold');
    assert.equal(seen[0].level, 'warn');
    assert.match(String(seen[0].args[0]), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, 'iso timestamp');
    assert.equal(seen[0].args[1], '[t]');
    assert.equal(seen[0].args[2], 'shown-warn');
    assert.equal(seen[1].level, 'error');
    assert.equal(seen[1].args[2], 'shown-error');
  } finally {
    guard.stop();
  }
});

test('createConsoleLogger stamps ISO timestamps and local time, or none', () => {
  const guard = capture(() => {});
  try {
    const iso = createConsoleLogger('[t]', { level: 'debug', timestamp: 'iso' });
    const isoLines: string[] = [];
    const isoGuard = capture((_level, args) => isoLines.push(String(args[0])));
    iso.info('msg');
    isoGuard.stop();
    assert.equal(isoLines.length, 1);
    assert.match(isoLines[0], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, 'iso stamp');

    const localLines: string[] = [];
    const localGuard = capture((_level, args) => localLines.push(String(args[0])));
    createConsoleLogger('[t]', { level: 'debug', timestamp: 'local' }).info('msg');
    localGuard.stop();
    assert.equal(localLines.length, 1);
    assert.match(localLines[0], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}Z$/, 'local stamp');

    const noneLines: string[] = [];
    const noneGuard = capture((_level, args) => noneLines.push(String(args[0])));
    createConsoleLogger('[t]', { level: 'debug', timestamp: 'none' }).info('msg');
    noneGuard.stop();
    assert.equal(noneLines.length, 1);
    assert.equal(noneLines[0], '[t]');
  } finally {
    guard.stop();
  }
});

test('extra args are forwarded after the message', () => {
  const seen: unknown[][] = [];
  const guard = capture((_level, args) => seen.push(args));
  try {
    createConsoleLogger('[t]', { level: 'debug', timestamp: 'none' }).warn('m', 1, { a: 2 });
    assert.deepEqual(seen[0], ['[t]', 'm', 1, { a: 2 }]);
  } finally {
    guard.stop();
  }
});
test('silentLogger never throws and never logs', () => {
  const guard = capture(() => {
    throw new Error('console should not be called');
  });
  try {
    silentLogger.debug('x');
    silentLogger.info('x');
    silentLogger.warn('x');
    silentLogger.error('x');
  } finally {
    guard.stop();
  }
});

test('debug level lets every call through (default is info)', () => {
  const seen: string[] = [];
  const guard = capture((_level, args) => seen.push(String(args[1])));
  try {
    const logger = createConsoleLogger('[t]', { level: 'debug', timestamp: 'none' });
    logger.debug('d');
    logger.info('i');
    logger.warn('w');
    logger.error('e');
    assert.deepEqual(seen, ['d', 'i', 'w', 'e']);
    assert.equal(seen.length, 4);
  } finally {
    guard.stop();
  }
});
