import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFirebaseAccessToken } from '../src/lib/firebaseAccessToken';

test('waits for Firebase restoration and obtains fresh SDK token for every request', async () => {
  let ready = false, calls = 0;
  const user = { uid: 'firebase-string-uid', async getIdToken() { assert.ok(ready); return `token-${++calls}`; } };
  const auth = { currentUser: user, async authStateReady() { ready = true; } };
  const token = createFirebaseAccessToken(async () => auth);
  assert.equal(await token(), 'token-1');
  assert.equal(await token(), 'token-2');
});
test('signed-out requests receive no customer token', async () => {
  assert.equal(await createFirebaseAccessToken(async () => ({ currentUser: null, async authStateReady() {} }))(), null);
});
test('account switch during refresh rejects the old identity', async () => {
  const auth = { currentUser: null as null | {uid: string; getIdToken(): Promise<string>}, async authStateReady() {} };
  auth.currentUser = { uid: 'alice', async getIdToken() { auth.currentUser = { uid: 'bob', async getIdToken() { return 'bob'; } }; return 'alice'; } };
  await assert.rejects(createFirebaseAccessToken(async () => auth), /Account changed/);
});
test('refresh failures propagate rather than downgrade to anonymous access', async () => {
  const token = createFirebaseAccessToken(async () => ({ async authStateReady() {}, currentUser: {uid: 'alice', async getIdToken(): Promise<string> { throw new Error('refresh failed'); }} }));
  await assert.rejects(token, /refresh failed/);
});
