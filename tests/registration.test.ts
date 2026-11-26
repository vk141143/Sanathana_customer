import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authErrorMessage } from '../src/lib/registration';

test('authErrorMessage returns message from error object', () => {
  assert.equal(authErrorMessage({ message: 'Email already in use' }, 'fallback'), 'Email already in use');
});

test('authErrorMessage strips Firebase prefix', () => {
  assert.equal(authErrorMessage({ message: 'Firebase: Something went wrong' }, 'fallback'), 'Something went wrong');
});

test('authErrorMessage returns fallback when no message', () => {
  assert.equal(authErrorMessage({}, 'fallback'), 'fallback');
});

test('authErrorMessage returns fallback for null error', () => {
  assert.equal(authErrorMessage(null, 'fallback'), 'fallback');
});
