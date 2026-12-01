import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSdkPlayResponse } from '../src/client.js';

const VID = '7711182090640837694';

function model() {
  return {
    status: 10,
    video_id: 'v02ebeg10000dc1pgmi7dldeq5iprep0',
    video_list: [
      {
        main_url: 'https://v11-hgweb.qznovelvod.com/video/tos/cn/a.mp4?a=1',
        video_meta: {
          definition: '1080p',
          codec_type: 'bytevc1',
          vwidth: 1920,
          vheight: 1080,
        },
        encrypt_info: {
          encrypt: true,
          spade_a: 'synthetic-spade',
          encryption_method: 'cenc-aes-ctr',
        },
      },
      {
        main_url: 'https://127.0.0.1/secret.mp4',
        video_meta: { definition: '720p', codec_type: 'h264' },
        encrypt_info: { encrypt: false },
      },
    ],
  };
}

test('parseSdkPlayResponse reads array renditions and keeps only public media', () => {
  const options = parseSdkPlayResponse(model(), VID);

  assert.equal(options.length, 1);
  assert.equal(options[0]?.vid, VID);
  assert.equal(options[0]?.quality, '1080p');
  assert.equal(options[0]?.width, 1920);
  assert.equal(options[0]?.height, 1080);
  assert.equal(options[0]?.codec, 'bytevc1');
  assert.equal(options[0]?.spadeA, 'synthetic-spade');
});

test('parseSdkPlayResponse accepts a cleartext rendition without spade_a', () => {
  const payload = model();
  payload.video_list[0]!.encrypt_info = { encrypt: false };
  const options = parseSdkPlayResponse(payload, VID);

  assert.equal(options.length, 1);
  assert.equal(options[0]?.spadeA, null);
});
