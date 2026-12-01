import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSuggestUrl, parseSuggestResponse } from '../src/providers/suggest.js';

test('buildSuggestUrl encodes the prefix and keeps the official path', () => {
  const url = new URL(buildSuggestUrl('红果 短剧'));

  assert.equal(url.origin, 'https://hongguoduanju.com');
  assert.equal(url.pathname, '/api/search/suggestion/');
  assert.equal(url.searchParams.get('aid'), '8662');
  assert.equal(url.searchParams.get('query'), '红果 短剧');
});

test('parseSuggestResponse cleans, de-duplicates and bounds suggestions', () => {
  const result = parseSuggestResponse({
    suggestionList: [
      { name: '红果免费短剧' },
      { name: ' 红果免费短剧 ' },
      { word: '红果短剧' },
      { name: '' },
      { keyword: 'ignored-keyword' },
    ],
  });

  assert.deepEqual(result, ['红果免费短剧', '红果短剧']);
});

test('parseSuggestResponse tolerates malformed payloads', () => {
  assert.deepEqual(parseSuggestResponse(null), []);
  assert.deepEqual(parseSuggestResponse({ suggestionList: 'bad' }), []);
});
