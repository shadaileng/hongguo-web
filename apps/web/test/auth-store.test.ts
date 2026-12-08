import assert from 'node:assert/strict';
import { createPinia, setActivePinia } from 'pinia';
import test from 'node:test';
import { useAuthStore } from '../src/stores/auth';
import { useLoadingStore } from '../src/stores/loading';
import { pinia } from '../src/stores/pinia';

test('auth form only stores whitelisted fields', () => {
  setActivePinia(createPinia());
  const auth = useAuthStore();

  auth.setField('username', 'viewer');
  auth.setField('password', 'password123');
  auth.setField('confirm', 'password123');
  auth.setField('code', '123456');
  auth.setField('role', 'admin');

  assert.deepEqual(auth.form, {
    username: 'viewer',
    password: 'password123',
    confirm: 'password123',
    code: '123456',
  });
  assert.equal(auth.isAuthenticated, false);
  assert.equal(auth.isAdmin, false);
});

test('auth actions drive both local and global loading state', async () => {
  setActivePinia(createPinia());
  const auth = useAuthStore();
  const loading = useLoadingStore(pinia);
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });

  const task = auth.track(async () => {
    await gate;
    return 'done';
  });

  assert.equal(auth.pending, true);
  assert.equal(loading.active, true);

  release?.();
  assert.equal(await task, 'done');
  assert.equal(auth.pending, false);
  assert.equal(loading.active, false);
});
