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
