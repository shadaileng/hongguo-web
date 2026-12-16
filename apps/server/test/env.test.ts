import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { envFileCandidates, loadEnvFiles, parseEnv } from '../src/env.ts';

test('parseEnv 解析注释、空行、export 前缀与引号，不执行插值', () => {
  const parsed = parseEnv([
    '# 注释',
    '',
    'PORT=8787',
    'export HOST = "0.0.0.0"',
    "AUTH_SECRET='a b=c'",
    'EMPTY=',
    'LITERAL=$PORT',
    'not a key=bad',
    '9KEY=bad',
    'NO_EQUALS',
  ].join('\n'));

  assert.equal(parsed.PORT, '8787');
  assert.equal(parsed.HOST, '0.0.0.0');
  assert.equal(parsed.AUTH_SECRET, 'a b=c');
  assert.equal(parsed.EMPTY, '');
  assert.equal(parsed.LITERAL, '$PORT');
  assert.equal(parsed['not a key'], undefined);
  assert.equal(parsed['9KEY'], undefined);
  assert.equal(parsed.NO_EQUALS, undefined);
});

test('loadEnvFiles 不覆盖已有环境变量，包括显式空值', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hg-env-'));
  try {
    writeFileSync(path.join(dir, '.env'), 'AUTH_SECRET=from-file\nEMPTY=from-file\nNEW=from-file\n');

    const target: Record<string, string | undefined> = {
      AUTH_SECRET: 'from-process',
      EMPTY: '',
    };
    const loaded = loadEnvFiles(target, dir);

    assert.equal(loaded.length, 1);
    assert.equal(target.AUTH_SECRET, 'from-process');
    assert.equal(target.EMPTY, '');
    assert.equal(target.NEW, 'from-file');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('loadEnvFiles 近处 .env 优先于工作区根目录 .env', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hg-env-'));
  const appDir = path.join(dir, 'apps', 'server');
  try {
    mkdirSync(appDir, { recursive: true });
    writeFileSync(path.join(dir, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n');
    writeFileSync(path.join(dir, '.env'), 'AUTH_SECRET=root\nROOT_ONLY=1\n');
    writeFileSync(path.join(dir, 'apps', '.env'), 'AUTH_SECRET=apps\n');
    writeFileSync(path.join(appDir, '.env'), 'AUTH_SECRET=server\nSERVER_ONLY=1\n');
    writeFileSync(path.join(dir, '.env.local'), 'IGNORED=1\n');

    const candidates = envFileCandidates(appDir);
    assert.deepEqual(candidates.slice(0, 3), [
      path.join(appDir, '.env'),
      path.join(dir, 'apps', '.env'),
      path.join(dir, '.env'),
    ]);

    const target: Record<string, string | undefined> = {};
    loadEnvFiles(target, appDir);
    assert.equal(target.AUTH_SECRET, 'server');
    assert.equal(target.ROOT_ONLY, '1');
    assert.equal(target.SERVER_ONLY, '1');
    assert.equal(target.IGNORED, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
