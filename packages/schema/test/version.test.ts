import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageSchemas } from '../src/pages.js';
import { SCHEMA_VERSION, validatePageSchema, validateSchemaDocument } from '../src/version.js';

const minimal = {
  id: 'custom',
  route: '/custom',
  title: '自定义',
  data: [],
  layout: { type: 'page', children: [] },
};

test('all built-in pages validate', () => {
  assert.equal(SCHEMA_VERSION, '1.6.0');
  assert.equal(pageSchemas.length, 12);
  for (const page of pageSchemas) {
    assert.ok(validatePageSchema(page), page.id);
  }
});

test('validatePageSchema accepts a minimal document and rejects malformed nodes', () => {
  assert.ok(validatePageSchema(minimal));
  assert.equal(validatePageSchema({ ...minimal, layout: { type: 'script' } }), null);
  assert.equal(validatePageSchema({ ...minimal, data: [{ id: 'x' }] }), null);
  assert.equal(validatePageSchema({ ...minimal, layout: { type: 'page', children: [{ type: 'bad_type' }] } }), null);
  assert.equal(validatePageSchema({ ...minimal, id: 'bad id' }), null);
});

test('validateSchemaDocument validates a remote bundle', () => {
  assert.deepEqual(validateSchemaDocument({ version: SCHEMA_VERSION, pages: [minimal] }), {
    version: SCHEMA_VERSION,
    pages: [minimal],
  });
  assert.equal(validateSchemaDocument({ version: 'x', pages: [{ id: 'bad' }] }), null);
  assert.equal(validateSchemaDocument({ version: 'x', pages: 'not-array' }), null);
});
