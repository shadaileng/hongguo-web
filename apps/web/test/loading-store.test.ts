import assert from 'node:assert/strict';
import test from 'node:test';
import { createPinia, setActivePinia } from 'pinia';
import { useLoadingStore } from '../src/stores/loading.ts';

test('后台刷新即使没有网络请求也会点亮全局指示', () => {
  setActivePinia(createPinia());
  const loading = useLoadingStore();
  assert.equal(loading.busy, false);

  loading.beginRefresh();
  assert.equal(loading.isRefreshing, true);
  assert.equal(loading.busy, true);
  assert.equal(loading.active, false);

  loading.endRefresh();
  assert.equal(loading.isRefreshing, false);
  assert.equal(loading.busy, false);
});

test('请求与刷新计数互不干扰，重置后统一归零', () => {
  setActivePinia(createPinia());
  const loading = useLoadingStore();
  loading.begin();
  loading.beginRefresh();
  assert.equal(loading.active, true);
  assert.equal(loading.isRefreshing, true);

  loading.beginRefresh();
  loading.endRefresh();
  assert.equal(loading.isRefreshing, true);

  loading.endRefresh();
  assert.equal(loading.isRefreshing, false);
  assert.equal(loading.busy, true);

  loading.reset();
  assert.equal(loading.pending, 0);
  assert.equal(loading.refreshing, 0);
  assert.equal(loading.busy, false);

  loading.end();
  loading.endRefresh();
  assert.equal(loading.pending, 0);
  assert.equal(loading.refreshing, 0);
});
