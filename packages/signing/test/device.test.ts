import assert from 'node:assert/strict';
import { createDecipheriv, createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { buildRegistrationRequest, createPlaybackDevice, DeviceRegistrationError } from '../src/device.js';

const SALT = Buffer.from(
  '4dd4c2e6b83162090e52b3c7a6733ba41cb2462b829ab58a196b39db57177524f49baf7f08e8d68d26a72e37c1a95a2f1f05a51892aef2949732b62a38aadd58',
  'hex',
);

test('registration payload decrypts to authenticated gzip JSON with anonymous phone profile', () => {
  const now = 1_800_000_000_000;
  const { url, init } = buildRegistrationRequest(now);
  assert.equal(new URL(url).hostname, 'log5-applog-lf.fqnovel.com');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['Content-Type'], 'application/octet-stream;tt-data=a');
  assert.equal(init.headers['log-encode-type'], 'gzip');
  assert.equal(init.headers['x-ss-dp'], '8662');
  assert.equal(init.headers['x-ss-stub'], createHash('md5').update(init.body).digest('hex').toUpperCase());
  const data = init.body;
  assert.equal(data.subarray(0, 6).toString('hex'), '746305100000');
  assert.equal((data.length - 38) % 16, 0);
  const derived = createHash('sha512')
    .update(Buffer.concat([createHash('sha512').update(data.subarray(6, 38)).digest(), SALT]))
    .digest();
  const decipher = createDecipheriv('aes-128-cbc', derived.subarray(0, 16), derived.subarray(16, 32));
  const plaintext = Buffer.concat([decipher.update(data.subarray(38)), decipher.final()]);
  const compressed = plaintext.subarray(64);
  assert.deepEqual(plaintext.subarray(0, 64), createHash('sha512').update(compressed).digest());
  const payload = JSON.parse(gunzipSync(compressed).toString('utf8')) as {
    magic_tag: string;
    _gen_time: number;
    header: Record<string, unknown>;
  };
  assert.equal(payload.magic_tag, 'ss_app_log');
  assert.equal(payload._gen_time, now);
  assert.equal(payload.header.os, 'Android');
  assert.equal(payload.header.os_version, '16');
  assert.equal(payload.header.device_model, '25053RT47C');
  assert.equal(payload.header.aid, 8662);
});

test('device identity is shared, frozen and prefers string IDs without reading token fields', async () => {
  let calls = 0;
  const device = createPlaybackDevice(async () => {
    calls++;
    const response: Record<string, unknown> = {
      device_id_str: '9007199254740993',
      install_id_str: '9007199254741993',
      device_id: 9007199254740992,
      install_id: 9007199254741992,
    };
    for (const name of ['device_token', 'cookies', 'account']) {
      Object.defineProperty(response, name, { get: () => { throw new Error(`must not read ${name}`); } });
    }
    return response;
  });
  const first = device.get();
  const pending = Array.from({ length: 20 }, () => device.get());
  assert.ok(pending.every((item) => item === first));
  await Promise.resolve();
  assert.equal(calls, 1);
  const identity = await first;
  assert.equal(identity.device_id, '9007199254740993');
  assert.equal(identity.iid, '9007199254741993');
  assert.deepEqual(Object.keys(identity).sort(), ['cdid', 'device_id', 'iid']);
  assert.match(identity.cdid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.ok(Object.isFrozen(identity));
  assert.ok((await Promise.all(pending)).every((item) => item === identity));
  assert.equal(device.get(), first);
  assert.equal(calls, 1);
});

test('registration failures enter a cooldown and can be reset', async () => {
  let now = 1_000_000;
  let calls = 0;
  let valid = false;
  const device = createPlaybackDevice(
    async () => {
      calls++;
      return valid ? { device_id: '1', install_id: '2' } : { device_id: 0, install_id: 0 };
    },
    { now: () => now, retryAfterMs: 10_000 },
  );
  await assert.rejects(device.register(), (error: unknown) => {
    assert.ok(error instanceof DeviceRegistrationError);
    assert.equal(error.registrationFailure, 'INVALID_RESPONSE');
    return true;
  });
  await assert.rejects(device.register(), (error: unknown) => error instanceof DeviceRegistrationError);
  assert.equal(calls, 1);
  now += 10_001;
  valid = true;
  device.reset();
  const identity = await device.register();
  assert.equal(identity.device_id, '1');
  assert.equal(identity.iid, '2');
  assert.equal(calls, 2);
});
