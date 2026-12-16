import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { COMMUNITY_SWARM, signAnnounce } from '../src/community/announce.js';
import { createCommunityKeyPair } from '../src/community/crypto.js';
import type { CommunityNetworkPort } from '../src/community/index.js';

interface ShareSettings {
  available: boolean;
  enabled: boolean;
  alias: string;
  items: Array<{
    dataset: string;
    enabled: boolean;
    scope: string;
    subjectId: string;
  }>;
}

test('社区模块：用户授权发布、签名接收、撤销与身份验证', async () => {
  const ctx = await createApp({
    authEnabled: true,
    userDb: ':memory:',
    authSecret: 'community-test-auth-secret',
    communityEnabled: true,
    communityDb: ':memory:',
    communityGossipIntervalMs: 3_600_000,
    communityPublishIntervalMs: 3_600_000,
    enableRateLimit: false,
    signedPlaybackEnabled: false,
    pythonDecoderEnabled: false,
  });
  const server = ctx.app.listen(0);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const jsonHeaders = { 'content-type': 'application/json' };

  try {
    const wellKnown = await (await fetch(`${base}/.well-known/hongguo-node`)).json() as {
      links: Array<{ rel: string; href: string }>;
    };
    assert.equal(wellKnown.links.length, 1);

    const config = await (await fetch(`${base}/api/config`)).json() as { community: boolean };
    assert.equal(config.community, true);

    const registered = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ username: 'community-user', password: 'password123' }),
    });
    assert.equal(registered.status, 200);
    const cookie = String(registered.headers.get('set-cookie') ?? '').split(';')[0];
    const me = await (await fetch(`${base}/api/auth/me`, { headers: { cookie } })).json() as {
      csrfToken: string;
    };
    const writeHeaders = { ...jsonHeaders, cookie, 'x-csrf-token': me.csrfToken };

    const initialConfig = await (await fetch(`${base}/api/admin/community-config`, { headers: { cookie } })).json() as {
      enabled: boolean;
      seeds: string[];
      gossipIntervalMs: number;
    };
    assert.equal(initialConfig.enabled, true, '管理员可读取运行时社区配置');

    const savedConfig = await (await fetch(`${base}/api/admin/community-config`, {
      method: 'POST',
      headers: writeHeaders,
      body: JSON.stringify({
        seeds: ['https://seed-a.example.com', 'not-a-url'],
        publicBaseUrl: 'https://self.example.com',
        gossipIntervalMs: 123,
      }),
    })).json() as {
      seeds: string[];
      publicBaseUrl: string;
      gossipIntervalMs: number;
    };
    assert.deepEqual(savedConfig.seeds, ['https://seed-a.example.com'], '非法种子被过滤');
    assert.equal(savedConfig.publicBaseUrl, 'https://self.example.com');
    assert.equal(savedConfig.gossipIntervalMs, 30_000, '间隔被限制在安全范围');

    const persisted = await (await fetch(`${base}/api/admin/community-config`, { headers: { cookie } })).json() as {
      seeds: string[];
    };
    assert.deepEqual(persisted.seeds, ['https://seed-a.example.com'], '配置写入后持久生效');

    const forbidden = await fetch(`${base}/api/me/community-share/consent`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ dataset: 'library.favorite', enabled: true }),
    });
    assert.equal(forbidden.status, 401, '共享授权必须登录');

    const pushed = await fetch(`${base}/api/me/library`, {
      method: 'POST',
      headers: writeHeaders,
      body: JSON.stringify({
        deviceId: 'community-test',
        items: [],
        events: [
          {
            seq: 1,
            kind: 'favorite',
            seriesId: '7711182077240036377',
            payload: JSON.stringify({ title: '社区测试剧', cover: 'https://example.com/cover.jpg' }),
          },
          {
            seq: 2,
            kind: 'history',
            seriesId: 'dramabox:42',
            payload: JSON.stringify({ title: '外部剧' }),
          },
        ],
      }),
    });
    assert.equal(pushed.status, 200);

    const enabled = await fetch(`${base}/api/me/community-share/consent`, {
      method: 'POST',
      headers: writeHeaders,
      body: JSON.stringify({
        dataset: 'library.favorite',
        enabled: true,
        scope: 'all',
        alias: '测试观众',
      }),
    });
    assert.equal(enabled.status, 200);
    const settings = await enabled.json() as ShareSettings;
    assert.equal(settings.available, true);
    assert.equal(settings.enabled, true);
    const favorite = settings.items.find((item) => item.dataset === 'library.favorite');
    assert.ok(favorite?.enabled);
    assert.match(favorite!.subjectId, /^usr_[a-f0-9]+$/);

    const history = settings.items.find((item) => item.dataset === 'library.history');
    assert.equal(history?.enabled, false, '收藏和历史的授权互相独立');

    await ctx.community!.publishNow();

    const feed = await (await fetch(`${base}/api/community/feed?dataset=library.favorite`)).json() as {
      items: Array<Record<string, unknown>>;
    };
    assert.equal(feed.items.length, 1);
    assert.equal(feed.items[0].seriesId, '7711182077240036377');
    assert.equal(feed.items[0].title, '社区测试剧');
    assert.equal(feed.items[0].subjectId, favorite!.subjectId);
    assert.equal(JSON.stringify(feed.items[0]).includes('community-user'), false, '不得暴露原始用户名');
    assert.equal(JSON.stringify(feed.items[0]).includes('Cookie'), false);

    const rawRecord = {
      type: 'community.library.v1',
      dataset: 'library.favorite',
      instanceId: 'attacker-instance',
      subjectId: 'usr_deadbeef',
      publicKey: 'invalid-key',
      kind: 'favorite',
      seriesId: '1234567890123456789',
      op: 'upsert',
      payload: { title: '伪造记录' },
      cursor: 999,
      timestamp: Date.now(),
      nonce: 'attack-nonce',
      ttl: 60_000,
      signature: 'invalid-signature',
      title: '篡改字段',
    };
    const ingest = await (await fetch(`${base}/api/community/ingest`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ records: [rawRecord] }),
    })).json() as { accepted: number; rejected: number };
    assert.deepEqual(ingest, { accepted: 0, rejected: 1 }, '篡改或非法签名的记录必须拒绝');

    const revoked = await fetch(`${base}/api/me/community-share/revoke`, {
      method: 'POST',
      headers: writeHeaders,
      body: JSON.stringify({ dataset: 'library.favorite' }),
    });
    assert.equal(revoked.status, 200);
    const afterRevoke = await (await fetch(`${base}/api/community/feed?dataset=library.favorite`)).json() as {
      items: unknown[];
    };
    assert.equal(afterRevoke.items.length, 0, '撤销后社区记录应被删除');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    ctx.community?.close();
    ctx.user?.close();
  }
});

test('社区模块：签名 announce、tracker scrape 与动态 trackerlist 扩展', async () => {
  const remoteKeys = createCommunityKeyPair('remote-auth-secret');
  const remoteInfo = {
    name: 'hongguo-drama-web',
    protocol: COMMUNITY_SWARM,
    instanceId: 'remote-instance',
    publicKey: remoteKeys.publicKey,
    version: '0.32.0',
    schemaVersion: '1.7.0',
    capabilities: ['discovery'],
  };
  const dynamicInfo = {
    name: 'hongguo-drama-web',
    protocol: COMMUNITY_SWARM,
    instanceId: 'dynamic-instance',
    publicKey: 'dynamic-public-key',
    version: '0.32.0',
    schemaVersion: '1.7.0',
    capabilities: ['discovery'],
  };
  const nodeInfoByHost: Record<string, unknown> = {
    'remote.example.com': remoteInfo,
    'dynamic.example.com': dynamicInfo,
  };

  const network: CommunityNetworkPort = {
    async fetchJson(url, init = {}) {
      const parsed = new URL(url);
      if (url === 'https://list.example.com/trackers.json') {
        return { trackers: ['https://dynamic.example.com'] };
      }
      if (parsed.pathname === '/api/community/nodeinfo') {
        const info = nodeInfoByHost[parsed.hostname];
        if (!info) throw new Error('unknown node');
        return info;
      }
      if (parsed.pathname === '/api/community/tracker/announce') return { accepted: 1, rejected: 0 };
      if (parsed.pathname === '/api/community/tracker/peers') return { swarm: COMMUNITY_SWARM, records: [] };
      if (parsed.pathname === '/api/community/peers') return { self: null, peers: [] };
      throw new Error(`unexpected network call: ${url}`);
    },
  };

  const ctx = await createApp({
    authEnabled: false,
    userDb: ':memory:',
    communityEnabled: true,
    communityDb: ':memory:',
    communityNetwork: network,
    communityGossipIntervalMs: 3_600_000,
    communityPublishIntervalMs: 3_600_000,
    enableRateLimit: false,
    signedPlaybackEnabled: false,
    pythonDecoderEnabled: false,
  });
  const server = ctx.app.listen(0);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    const announce = signAnnounce({
      instanceId: remoteInfo.instanceId,
      baseUrl: 'https://remote.example.com',
      publicKey: remoteKeys.publicKey,
      version: remoteInfo.version,
      schemaVersion: remoteInfo.schemaVersion,
      capabilities: remoteInfo.capabilities,
      timestamp: Date.now(),
      nonce: 'tracker-test-nonce',
      ttl: 600_000,
    }, remoteKeys.privateKeyEnc, 'remote-auth-secret');

    const accepted = await (await fetch(`${base}/api/community/tracker/announce`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ announce }),
    })).json() as { accepted: number; rejected: number };
    assert.deepEqual(accepted, { accepted: 1, rejected: 0 });

    const scraped = await (await fetch(
      `${base}/api/community/tracker/peers?swarm=${encodeURIComponent(COMMUNITY_SWARM)}`,
    )).json() as { records: typeof announce[] };
    assert.equal(scraped.records.length, 1);
    assert.equal(scraped.records[0].instanceId, remoteInfo.instanceId);
    assert.equal(scraped.records[0].signature, announce.signature);

    ctx.community!.updateConfig({ trackersUrl: 'https://list.example.com/trackers.json' });
    await ctx.community!.gossipNow();

    const peers = await (await fetch(`${base}/api/community/instances`)).json() as {
      items: Array<{ baseUrl: string }>;
    };
    const baseUrls = peers.items.map((item) => item.baseUrl);
    assert.ok(baseUrls.includes('https://remote.example.com'), 'announce peer 应进入实例列表');
    assert.ok(baseUrls.includes('https://dynamic.example.com'), '动态 trackerlist 发现的实例应进入列表');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    ctx.community?.close();
  }
});
