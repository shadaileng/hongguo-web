import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HongguoError, isRetryableError } from '../src/errors.js';

test('HongguoError retryable follows kind unless explicitly overridden', () => {
  assert.equal(isRetryableError(new HongguoError('x', 'upstream')), true);
  assert.equal(isRetryableError(new HongguoError('x', 'timeout')), true);
  assert.equal(isRetryableError(new HongguoError('x', 'not-found')), false);
  assert.equal(isRetryableError(new HongguoError('x', 'preview-only')), false);
  assert.equal(isRetryableError(new HongguoError('x', 'input')), false);
  assert.equal(isRetryableError(new HongguoError('x', 'blocked')), false);
  assert.equal(isRetryableError(new HongguoError('x', 'format')), false);
  assert.equal(isRetryableError(new HongguoError('x', 'format', { retryable: true })), true);
  assert.equal(isRetryableError(new HongguoError('x', 'upstream', { retryable: false })), false);
});

test('plain errors are retryable only for allow-listed transient codes', () => {
  for (const code of [
    'EMPTY_RESPONSE',
    'TIMEOUT',
    'UPSTREAM',
    'PYTHON_DECODER_TIMEOUT',
    'PYTHON_DECODER_UNAVAILABLE',
  ]) {
    assert.equal(isRetryableError(new Error(code)), true, code);
  }
  // Decoder codes may arrive as "<CODE>:<ExceptionClass>".
  assert.equal(isRetryableError(new Error('PYTHON_DECODER_TIMEOUT:TimeoutError')), true);
  for (const code of [
    'QUALITY_UNAVAILABLE',
    'NO_COMPATIBLE_SOURCE',
    'BUSINESS_REJECTED',
    'PYTHON_DECODER_DISABLED',
    'INVALID_VID',
  ]) {
    assert.equal(isRetryableError(new Error(code)), false, code);
  }
  assert.equal(isRetryableError(new Error('upstream returned token abc')), false);
  assert.equal(isRetryableError('EMPTY_RESPONSE'), false);
  assert.equal(isRetryableError(null), false);
});
