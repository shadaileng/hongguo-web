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
    assert.equal(migrationStatus.current, '002_create_user_indexes');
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
    assert.equal(migrationResult.skipped.length, 2);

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
