import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Argus, Ladon, ProtoBuf, signPlayer, Simon } from '../src/signature.js';

const GOLDEN = [
  {
    query: 'aid=1967&device_id=dev_aaaaaaaa&iid=111',
    ts: 1_700_000_000,
    randField: 659662259,
    want:
      '8oHyrVYEy1xDCDlx64ko40qC6JC9VYY/ZkjJzEl50iSFDw8Yfph1hupLxfKrA9GswSEz0Yi4goA7OQ4u+H8ECdOaQDL4GduQ3LULSq9Q4iSEGbS3L6G24GXChtnmPr6n46M2PLlKpXvF7uE0lhH4yD+X69FpdM41gQwx5Y5U3NdwXFaxlqYFszyp7dlUE6BEBWqwDsiAH8Jk9TGKr/jfHt4fVmMc9zRyNRdGeV0x6aP//x7aV+8Po8a/9KK3UNG5KEpmIgzRT6NUttkBP9gRNUh3',
  },
  {
    query: 'aid=1967&device_id=dev_bbbbbbbbbbbbbbbb&iid=222',
    ts: 1_700_000_001,
    randField: 1315257197,
    want:
      '8oGWgilKQHD4eCdd0VB0vBSbTAkv/3xWE2YWJkxic35CgXkxrUlMTz05HJAak5b5Xx9yxohnoAAcEX//MI9t7XBBtnPwOTaJzkJgBLaYOOotfI7YuqhsEbE5BB363bhKz/Qw/+MI5gH6pgdAXfsRj68u7Qwu3gqCY1NYstqNZFFVrph7dWtXDBYM1aoVEyfkYD2haoaOr9D/gl1zdzAAzbW7we6lr9/zFApbuNsbr2dagdUrQc51QNN0HBOtIkpVBVunDwXM8qR271Ei+Pa4EgKy',
  },
  {
    query: 'aid=1967&device_id=X&iid=333',
    ts: 1_234_567_890,
    randField: 554000487,
    want:
      '8oEOCRTb0LQf+M+MsliYu4M9kBzAlzXvFgL/Ub198hyoBGxYfNXLAENmH+K/10JQ+Rbhm2zRxNtNv5wVd885xcb6C6F10zp/9jVeGHGz8plz8W3UXHHNrFKjJptjQElGDbyaVLSKt56+HfwO7ENYMfjVv/5PNi1upVciiHqyOPDDAtwi/fZkwBoU1kC7RolMOuedn4lCg/s0CjnNvxFT0QpF/K0yoW3Zpu30tkadIET7WbZ3+7KT3c1yAA6RKWI4mmw=',
  },
  {
    query: 'aid=1967&device_id=test_device_id&iid=456&version_name=6.5.1.32',
    ts: 1_700_000_000,
    randField: 420072733,
    want:
      '8oHu8LnZm0OtJJIaSr1427D+yeH70h5aZTVjoSW7MfFi/hk1LhjTqsEEWYpwcHfK4/2SXuJxTtopRcPeHzVpeFpUD4B4yxEG7REejpCZ1OqeAaLsw/lMebwUjUHrUjnAZCKq0QyimnwdiTiYIsH3GfiK/xlPcFcARqwX7RkI1qnnWUgiJVDEacSm8yhBat6MvDVOa7+U2MgcLu7Q26pFzX8VX5F+ryP76ETs1nRGLmlhHkwyiKb6CETstvGQnJgocgZBNNvlHD2/P+4LWjFMvhNK',
  },
];

test('Argus ProtoBuf bean and uint32 varint overflow match golden values', () => {
  const bean = new ProtoBuf();
  bean
    .putVarint(1, 1077940818)
    .putVarint(2, 2)
    .putVarint(3, 305419896)
    .putUtf8(4, '1967')
    .putUtf8(5, 'test_device_id')
    .putUtf8(6, '1611921764')
    .putUtf8(7, '')
    .putUtf8(8, '')
    .putVarint(9, 0)
    .putUtf8(10, '')
    .putUtf8(11, '')
    .putVarint(12, 3400000000)
    .putBytes(13, Buffer.from('106e34a2b8c7', 'hex'))
    .putBytes(14, Buffer.from('ac5095fc674e', 'hex'))
    .putProtobuf(15, new ProtoBuf().putVarint(1, 1).putVarint(2, 1).putVarint(3, 1).putVarint(7, 0xc792eccc))
    .putUtf8(16, '')
    .putUtf8(20, 'none')
    .putVarint(21, 738)
    .putProtobuf(23, new ProtoBuf().putUtf8(1, 'NX551J').putVarint(2, 8196).putVarint(4, 0x80e0d800))
    .putVarint(25, 2);
  assert.equal(
    bean.toBuf().toString('hex'),
    '08d2a4808204100218f8acd191012204313936372a0e746573745f6465766963655f6964320a313631313932313736343a004200480052005a006080c49fd50c6a06106e34a2b8c77206ac5095fc674e7a0c08011001180138ccd9cbbc0c820100a201046e6f6e65a801e205ba01110a064e583535314a1084402080b0838708c80102',
  );
  assert.equal(new ProtoBuf().putVarint(1, -1).putVarint(2, 4294967301n).toBuf().toString('hex'), '08ffffffff0f1005');
});

test('Simon ciphertext and expanded round keys match golden values', () => {
  const key = [1111111111111111111n, 2222222222222222222n, 3333333333333333333n, 4444444444444444444n];
  const want: [bigint, bigint] = [6071150433487837324n, 2027321285990159935n];
  assert.deepEqual(Simon.encrypt(1234567890123456789n, 9876543210987654321n, key), want);
  assert.deepEqual(Simon.encrypt(1234567890123456789n, BigInt.asIntN(64, 9876543210987654321n), key), want);
  assert.deepEqual(Simon.keyExpansion(key).slice(68), [
    13679004903447286117n,
    6988159389011166349n,
    12845848347567849394n,
    14469362449063813004n,
  ]);
});

test('Ladon and Argus hash vectors match golden values', () => {
  assert.equal(
    Ladon.encrypt(1_700_000_000, 1_611_921_764, 1967, Buffer.from('01020304', 'hex')),
    'AQIDBKM7Y7bWnOIUXmTybD6/MpGbuge4sBwUJsyHVivhtMsH',
  );
  assert.equal(Argus.bodyHash('').toString('hex'), '106e34a2b8c7');
  assert.equal(Argus.queryHash('').toString('hex'), '106e34a2b8c7');
  assert.equal(Argus.queryHash('aid=1967&device_id=123').toString('hex'), '925b8d86b20f');
  assert.equal(Argus.bodyHash('ac3ef48caa08fa3ed5e025da69edc645').toString('hex'), '5048b6e949d0');
});

for (const [index, row] of GOLDEN.entries()) {
  test(`Argus551 exact ciphertext vector ${index + 1}`, () => {
    const device = new URLSearchParams(row.query).get('device_id') ?? '';
    assert.equal(Argus.sign(row.query, '', row.ts, 1967, 1_611_921_764, device, '', row.randField), row.want);
    assert.equal(
      Argus.sign(row.query, '', row.ts, 1967, 1_611_921_764, device, '', row.randField + 4294967296),
      row.want,
      'nonce truncates uint32',
    );
    assert.equal(
      signPlayer({
        query: row.query,
        body: null,
        ts: row.ts,
        randField: row.randField,
        ladonRandom: Buffer.from('01020304', 'hex'),
      })['x-argus'],
      row.want,
    );
  });
}

test('raw body binds x-ss-stub and x-argus while iid never enters field16', () => {
  const input = {
    query: 'aid=1967&device_id=test_device_id&iid=456&version_name=6.5.1.32',
    ts: 1_700_000_000,
    randField: 420072733,
    ladonRandom: Buffer.from('01020304', 'hex'),
  };
  const empty = signPlayer(input);
  assert.deepEqual(empty, signPlayer({ ...input, body: Buffer.alloc(0) }));
  assert.equal(empty['x-argus'], GOLDEN[3]!.want);
  assert.equal(empty['x-ladon'], 'AQIDBKM7Y7bWnOIUXmTybD6/MpGbuge4sBwUJsyHVivhtMsH');
  assert.equal(empty['x-khronos'], '1700000000');
  assert.equal(empty['x-ss-req-ticket'], '1700000000000');
  assert.equal(empty['x-ss-stub'], undefined);
  const body = signPlayer({ ...input, body: Buffer.from('{"x":1}') });
  assert.equal(body['x-ss-stub'], 'ac3ef48caa08fa3ed5e025da69edc645');
  assert.notEqual(body['x-argus'], empty['x-argus']);
  assert.equal(body['x-ladon'], empty['x-ladon']);
});
