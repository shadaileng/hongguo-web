import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SchemaNode } from '../src/types.js';
import { pageSchemas } from '../src/pages.js';

function findNode(nodes: readonly SchemaNode[] | undefined, type: string): SchemaNode | null {
  for (const node of nodes ?? []) {
    if (node.type === type) return node;
    const found = findNode(node.children as readonly SchemaNode[] | undefined, type);
    if (found) return found;
  }
  return null;
}

function findButton(nodes: readonly SchemaNode[] | undefined, label: string): SchemaNode | null {
  for (const node of nodes ?? []) {
    if (node.type === 'button' && node.props?.label === label) return node;
    const found = findButton(node.children as readonly SchemaNode[] | undefined, label);
    if (found) return found;
  }
  return null;
}

test('detail page 返回发现 navigates home instead of using history back', () => {
  const detail = pageSchemas.find((page) => page.id === 'detail');
  assert.ok(detail, 'detail page exists');

  const button = findButton(detail.layout.children as SchemaNode[], '返回发现');
  assert.ok(button, 'button exists');
  assert.deepEqual(button.on?.click, { type: 'navigate', to: '/' });
});

test('detail page binds sequels data source to the current route series', () => {
  const detail = pageSchemas.find((page) => page.id === 'detail');
  assert.ok(detail, 'detail page exists');

  const spec = detail.data.find((item) => item.id === 'sequels');
  assert.ok(spec, 'sequels data source exists');
  assert.equal(spec.source, 'detail.sequels');
  assert.deepEqual(spec.params, { seriesId: '{$route.params.id}' });
});

test('play page plays the next episode when the player fires ended', () => {
  const play = pageSchemas.find((page) => page.id === 'play');
  assert.ok(play, 'play page exists');

  const videoPlayer = findNode(play.layout.children as SchemaNode[], 'video-player');
  assert.ok(videoPlayer, 'video-player node exists');
  assert.deepEqual(videoPlayer.on?.ended, { type: 'play-next' });
});

test('home page switches category via ?tab= query and gates each section', () => {
  const home = pageSchemas.find((page) => page.id === 'home');
  assert.ok(home, 'home page exists');

  const tabBar = findNode(home.layout.children as SchemaNode[], 'tab-bar');
  assert.ok(tabBar, 'tab-bar node exists');
  const tabs = tabBar.props?.tabs as Array<{ value: string; label: string }>;
  assert.deepEqual(
    tabs.map((item) => item.value),
    ['hot', 'real', 'comic', 'ai'],
    'tab values are hot/real/comic/ai',
  );
  assert.equal(tabBar.props?.active, '$route.query.tab');
  assert.deepEqual(tabBar.on?.change, {
    type: 'navigate',
    to: '/',
    query: { tab: '{$event.value}' },
  });

  const sections = (home.layout.children as SchemaNode[]).filter((node) => node.type === 'section');
  assert.equal(sections.length, 5, 'home has 5 sections: 近期上新 + 4 tab sections');

  const hot = sections.find((node) => node.props?.title === '热播总榜');
  const real = sections.find((node) => node.props?.title === '真人短剧');
  const comic = sections.find((node) => node.props?.title === '漫剧');
  const ai = sections.find((node) => node.props?.title === 'AI 短剧');
  assert.ok(hot && real && comic && ai, '4 tab sections exist');
  assert.deepEqual(hot.when, { path: 'route.query.tab', op: 'eq', value: 'hot' });
  assert.deepEqual(real.when, { path: 'route.query.tab', op: 'eq', value: 'real' });
  assert.deepEqual(comic.when, { path: 'route.query.tab', op: 'eq', value: 'comic' });
  // 默认 tab（未设 ?tab= 或 ?tab=ai）展示 AI 短剧：非 hot/real/comic 均视为 AI
  assert.deepEqual(ai.when, [
    { path: 'route.query.tab', op: 'neq', value: 'hot' },
    { path: 'route.query.tab', op: 'neq', value: 'real' },
    { path: 'route.query.tab', op: 'neq', value: 'comic' },
  ]);

  const specs = home.data.filter((spec) => spec.id !== 'newReleases');
  assert.equal(specs.length, 4, '4 tab data sources');
  for (const spec of specs) {
    assert.equal(spec.source, 'catalog.list');
    assert.ok(spec.when, `data source ${spec.id} is gated by ?tab=`);
  }
  const defaultAi = specs.find((spec) => spec.id === 'ai');
  assert.deepEqual(defaultAi?.when, [
    { path: 'route.query.tab', op: 'neq', value: 'hot' },
    { path: 'route.query.tab', op: 'neq', value: 'real' },
    { path: 'route.query.tab', op: 'neq', value: 'comic' },
  ]);
});
