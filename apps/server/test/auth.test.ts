import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { hashPassword, totpAt, verifyPassword, verifyTotp } from '../src/user/crypto.js';

test('password hashing and RFC 6238 TOTP vectors', () => {
  const { hash, salt } = hashPassword('correct horse battery staple');
  assert.equal(verifyPassword('correct horse battery staple', salt, hash), true);
  assert.equal(verifyPassword('wrong password', salt, hash), false);

  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(totpAt(secret, 1), '287082', 'RFC 6238 vector truncated to 6 digits');
  assert.equal(verifyTotp(secret, '287082', 59_000, 0), 1);
  assert.equal(verifyTotp(secret, '12345678', 59_000, 0), null);
});

test('register, library sync, TOTP login and admin routes', async () => {
  const ctx = await createApp({
    authEnabled: true,
    userDb: ':memory:',
    authSecret: 'test-auth-secret',
    enableRateLimit: false,
    signedPlaybackEnabled: false,
    pythonDecoderEnabled: false,
  });
  const server = ctx.app.listen(0);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const jsonHeaders = { 'content-type': 'application/json' };

  try {
    const registered = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ username: 'admin', password: 'password123' }),
    });
    assert.equal(registered.status, 200);
    const firstUser = (await registered.json()) as {
      user: { id: string; role: string };
      totp: { enabled: boolean; available: boolean };
    };
    assert.equal(firstUser.user.role, 'admin', 'first registered user becomes admin');
    assert.deepEqual(firstUser.totp, { enabled: false, available: true });
    const cookie = String(registered.headers.get('set-cookie') ?? '').split(';')[0];
    assert.ok(cookie.startsWith('hg_session='));

    const me = await (await fetch(`${base}/api/auth/me`, { headers: { cookie } })).json() as {
      csrfToken: string;
      totp: { available: boolean };
    };
    assert.ok(me.csrfToken);
    assert.equal(me.totp.available, true);

    const writeHeaders = { ...jsonHeaders, cookie, 'x-csrf-token': me.csrfToken };
    const forbidden = await fetch(`${base}/api/me/library`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ items: [] }),
    });
    assert.equal(forbidden.status, 401, 'library writes require a session');

    const pushed = await fetch(`${base}/api/me/library`, {
      method: 'POST',
      headers: writeHeaders,
      body: JSON.stringify({
        deviceId: 'test',
        items: [
          {
            kind: 'favorite',
            seriesId: '1234567890123456789',
            payload: JSON.stringify({ title: '测试剧' }),
            updatedAt: Date.now(),
          },
          {
            kind: 'history',
            seriesId: 'dramabox:12345',
            payload: JSON.stringify({ title: '外部剧' }),
            updatedAt: Date.now(),
          },
        ],
      }),
    });
    assert.equal(pushed.status, 200);

    const pulled = await (await fetch(`${base}/api/me/library`, { headers: { cookie } })).json() as {
      items: Array<{ seriesId: string; payload: string }>;
    };
    assert.equal(pulled.items.length, 2);
    assert.ok(pulled.items.some((item) => item.seriesId === '1234567890123456789'));
    assert.ok(pulled.items.some((item) => item.seriesId === 'dramabox:12345'), '外部源复合 ID 必须可同步');
    assert.equal(JSON.parse(pulled.items.find((item) => item.seriesId === '1234567890123456789')!.payload).title, '测试剧');

    const eventSeries = '7711182077240036377';
    const eventPush = await fetch(`${base}/api/me/library`, {
      method: 'POST',
      headers: writeHeaders,
      body: JSON.stringify({
        deviceId: 'dev1',
        items: [],
        events: [
          { seq: 1, kind: 'favorite', seriesId: eventSeries, payload: JSON.stringify({ title: '事件A' }) },
          { seq: 2, kind: 'favorite', seriesId: eventSeries, payload: JSON.stringify({ title: '事件B' }) },
        ],
      }),
    });
    assert.equal(eventPush.status, 200, '带序号事件可写入');
    const duplicate = await fetch(`${base}/api/me/library`, {
      method: 'POST',
      headers: writeHeaders,
      body: JSON.stringify({
        deviceId: 'dev1',
        items: [],
        events: [{ seq: 1, kind: 'favorite', seriesId: eventSeries, payload: JSON.stringify({ title: '事件C' }) }],
      }),
    });
    assert.equal(duplicate.status, 200, '重复事件请求本身合法');
    const withEvents = await (await fetch(`${base}/api/me/library?events=1`, { headers: { cookie } })).json() as {
      items: Array<{ seriesId: string; payload: string; conflict?: boolean }>;
      events: Array<{ deviceId: string; seq: number }>;
    };
    const eventItem = withEvents.items.find((entry) => entry.seriesId === eventSeries)!;
    assert.equal(JSON.parse(eventItem.payload).title, '事件B', '重复 seq 不能覆盖较新事件');
    assert.ok(withEvents.events.some((entry) => entry.deviceId === 'dev1' && entry.seq === 2));

    const parallelLogin = await fetch(`${base}/api/auth/login/password`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ username: 'admin', password: 'password123' }),
    });
    const parallelCookie = String(parallelLogin.headers.get('set-cookie') ?? '').split(';')[0];
    const parallelCsrf = ((await parallelLogin.json()) as { csrfToken: string }).csrfToken;
    const parallelPush = await fetch(`${base}/api/me/library`, {
      method: 'POST',
      headers: { ...jsonHeaders, cookie: parallelCookie, 'x-csrf-token': parallelCsrf },
      body: JSON.stringify({
        deviceId: 'dev2',
        items: [],
        events: [{ seq: 1, kind: 'favorite', seriesId: eventSeries, payload: JSON.stringify({ title: '事件D' }) }],
      }),
    });
    assert.equal(parallelPush.status, 200);
    const conflictPull = await (await fetch(`${base}/api/me/library`, { headers: { cookie } })).json() as {
      items: Array<{ seriesId: string; payload: string; conflict?: boolean }>;
    };
    const conflictItem = conflictPull.items.find((entry) => entry.seriesId === eventSeries)!;
    assert.equal(JSON.parse(conflictItem.payload).title, '事件D', '最后到达的事件更新当前视图');
    assert.equal(conflictItem.conflict, true, '两端短窗口内写入不同 payload 时标记冲突');

    const rejected = await fetch(`${base}/api/me/library`, {
      method: 'POST',
      headers: writeHeaders,
      body: JSON.stringify({
        deviceId: 'test',
        items: [{ kind: 'favorite', seriesId: '../secret', payload: '{}' }],
      }),
    });
    assert.equal(rejected.status, 400, '放宽 ID 后仍须拒绝路径字符');

    const users = await (await fetch(`${base}/api/admin/users`, { headers: { cookie } })).json() as {
      items: unknown[];
    };
    assert.equal(users.items.length, 1);

    const second = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ username: 'viewer', password: 'password123' }),
    });
    assert.equal(second.status, 200);
    const viewerCookie = String(second.headers.get('set-cookie') ?? '').split(';')[0];
    const viewerUser = ((await second.json()) as { user: { id: string; role: string } }).user;
    assert.equal(viewerUser.role, 'user');
    const denied = await fetch(`${base}/api/admin/users`, { headers: { cookie: viewerCookie } });
    assert.equal(denied.status, 403, 'non-admin users cannot access admin routes');

    const migrationStatus = await (await fetch(`${base}/api/admin/migrations`, { headers: { cookie } })).json() as {
      current: string;
      pending: string[];
    };
    assert.equal(migrationStatus.current, '003_library_events_and_versions');
    assert.deepEqual(migrationStatus.pending, []);

    const migrationDenied = await fetch(`${base}/api/admin/migrations`, { headers: { cookie: viewerCookie } });
    assert.equal(migrationDenied.status, 403, 'non-admin users cannot read migration status');

    const migrationRun = await fetch(`${base}/api/admin/migrations/run`, {
      method: 'POST',
      headers: { ...jsonHeaders, cookie, 'x-csrf-token': me.csrfToken },
      body: '{}',
    });
    assert.equal(migrationRun.status, 200);
    const migrationResult = (await migrationRun.json()) as { applied: string[]; skipped: string[] };
    assert.deepEqual(migrationResult.applied, []);
    assert.equal(migrationResult.skipped.length, 3);

    const deleteSelf = await fetch(`${base}/api/admin/users/${firstUser.user.id}`, {
      method: 'DELETE',
      headers: { ...jsonHeaders, cookie, 'x-csrf-token': me.csrfToken },
    });
    assert.equal(deleteSelf.status, 400, 'admin cannot delete the current account');

    const deleted = await fetch(`${base}/api/admin/users/${viewerUser.id}`, {
      method: 'DELETE',
      headers: { ...jsonHeaders, cookie, 'x-csrf-token': me.csrfToken },
    });
    assert.equal(deleted.status, 200);
    const afterDelete = await (await fetch(`${base}/api/admin/users`, { headers: { cookie } })).json() as {
      items: unknown[];
    };
    assert.equal(afterDelete.items.length, 1, 'deleted user is removed from the list');
    const viewerMe = await fetch(`${base}/api/auth/me`, { headers: { cookie: viewerCookie } });
    assert.equal(viewerMe.status, 401, 'deleted user sessions are revoked');

    const setup = await (await fetch(`${base}/api/auth/totp/setup`, {
      method: 'POST',
      headers: writeHeaders,
      body: '{}',
    })).json() as { secret: string };
    const step = Math.floor(Date.now() / 30_000);
    const enabled = await fetch(`${base}/api/auth/totp/enable`, {
      method: 'POST',
      headers: writeHeaders,
      body: JSON.stringify({ code: totpAt(setup.secret, step) }),
    });
    assert.equal(enabled.status, 200);

    const loggedOut = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: writeHeaders,
      body: '{}',
    });
    assert.equal(loggedOut.status, 200);

    const totpLogin = await fetch(`${base}/api/auth/login/totp`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ username: 'admin', code: totpAt(setup.secret, step + 1) }),
    });
    assert.equal(totpLogin.status, 200, 'TOTP is a standalone login method');
    assert.ok(String(totpLogin.headers.get('set-cookie') ?? '').startsWith('hg_session='));
    const totpLoginBody = (await totpLogin.json()) as { totp: { enabled: boolean; available: boolean } };
    assert.deepEqual(totpLoginBody.totp, { enabled: true, available: true });

    const replay = await fetch(`${base}/api/auth/login/totp`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ username: 'admin', code: totpAt(setup.secret, step + 1) }),
    });
    assert.equal(replay.status, 401, 'a dynamic code cannot be reused');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    ctx.user?.close();
  }
});
