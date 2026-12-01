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
    ['new', 'hot', 'real', 'comic', 'ai'],
    'tab values are new/hot/real/comic/ai',
  );
  assert.equal(tabBar.props?.active, '$route.query.tab');
  assert.deepEqual(tabBar.on?.change, {
    type: 'navigate',
    to: '/',
    query: { tab: '{$event.value}' },
  });

  // 5 个 section：近期上新 + 4 个分类，各自按 ?tab= 门控
  const sections = (home.layout.children as SchemaNode[]).filter((node) => node.type === 'section');
  assert.equal(sections.length, 5, 'home has 5 sections, one per tab');

  const notOthers = (others: string[]) =>
    others.map((op) => ({ path: 'route.query.tab', op: 'neq', value: op }));

  const newSec = sections.find((node) => node.props?.title === '近期上新');
  const hot = sections.find((node) => node.props?.title === '热播总榜');
  const real = sections.find((node) => node.props?.title === '真人短剧');
  const comic = sections.find((node) => node.props?.title === '漫剧');
  const ai = sections.find((node) => node.props?.title === 'AI 短剧');
  assert.ok(newSec && hot && real && comic && ai, '5 tab sections exist');
  // 近期上新为默认 tab：非 hot/real/comic/ai（含未设 ?tab=）
  assert.deepEqual(newSec.when, notOthers(['hot', 'real', 'comic', 'ai']));
  assert.deepEqual(hot.when, { path: 'route.query.tab', op: 'eq', value: 'hot' });
  assert.deepEqual(real.when, { path: 'route.query.tab', op: 'eq', value: 'real' });
  assert.deepEqual(comic.when, { path: 'route.query.tab', op: 'eq', value: 'comic' });
  assert.deepEqual(ai.when, { path: 'route.query.tab', op: 'eq', value: 'ai' });

  // 每个 section 对应一个数据源，且数据源门控与 section 一致
  const specs = home.data;
  assert.equal(specs.length, 5, '5 data sources, one per tab');
  const newSpec = specs.find((spec) => spec.id === 'newReleases');
  assert.equal(newSpec?.source, 'catalog.newReleases');
  assert.deepEqual(newSpec?.when, notOthers(['hot', 'real', 'comic', 'ai']));
  for (const [id, value] of [
    ['rankings', 'hot'],
    ['real', 'real'],
    ['comic', 'comic'],
    ['ai', 'ai'],
  ] as const) {
    const spec = specs.find((s) => s.id === id);
    assert.equal(spec?.source, 'catalog.list', `data source ${id}`);
    assert.deepEqual(spec?.when, { path: 'route.query.tab', op: 'eq', value });
  }
});
