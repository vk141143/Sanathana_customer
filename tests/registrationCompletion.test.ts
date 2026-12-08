import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createRegistrationCompleter, registrationFailure } from '../src/lib/registrationCompletion';

function fixture(initial: Record<string, any> | null = null) {
  const state = { profile: initial, user: { id: 'auth-uuid', email: 'new@example.com', email_confirmed_at: '2026-11-22' } as any,
    password: '', writes: 0, updates: 0, failInsert: null as any, failPassword: null as any,
    concurrent: null as Record<string, any> | null, otpError: null as any, queries: [] as any[], session: true };
  const client = {
    auth: {
      getUser: async () => ({ data: { user: state.session ? state.user : null }, error: null }),
      getSession: async () => ({ data: { session: state.session ? { user: state.user, access_token: 'test-token' } : null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      updateUser: async ({ password }: { password: string }) => {
        state.updates++;
        if (state.failPassword) return { data: { user: null }, error: state.failPassword };
        if (state.password === password) return { error: { code: 'same_password', message: 'Same password' } };
        state.password = password; return { data: { user: state.user }, error: null };
      },
      signUp: async () => { throw new Error('Regression: second signup of OTP-verified user'); },
      signOut: async () => { throw new Error('Regression: verified session was destroyed'); },
      signInWithOtp: async () => ({ data: {}, error: null }),
      verifyOtp: async (input: any) => { assert.equal(input.type, 'email'); return { data: { session: { access_token: 'test-token' } }, error: state.otpError }; },
      signInWithPassword: async () => ({ data: { user: state.user, session: { access_token: 'test-token' } }, error: null }),
    },
    from(table: string) {
      assert.equal(table, 'users');
      let op = 'select'; let value: any; const filters: any[] = [];
      const run = async () => {
        state.queries.push({ op, filters: [...filters] });
        if (op === 'select') return { data: state.profile ? { ...state.profile } : null, error: null };
        state.writes++;
        if (op === 'insert') {
          if (state.failInsert) return { error: state.failInsert };
          state.profile ??= state.concurrent ?? { ...value, firebase_uid: null, chant_count: 108 };
        } else if (state.profile && filters.every(([key, val]) => state.profile![key] === val)) Object.assign(state.profile, value);
        return { error: null };
      };
      const query = {
        select: (_: string) => query,
        eq: (key: string, val: any) => { filters.push([key, val]); return query; },
        is: (key: string, val: any) => { filters.push([key, val]); return query; },
        maybeSingle: run,
        upsert: (data: any, opts: any) => { assert.deepEqual(opts, { onConflict: 'id', ignoreDuplicates: true }); op = 'insert'; value = data; return query; },
        update: (data: any) => { op = 'update'; value = data; return query; },
        then: (resolve: any, reject: any) => run().then(resolve, reject),
      };
      return query;
    },
  } as unknown as SupabaseClient;
  return { state, client, complete: createRegistrationCompleter(client) };
}
const row = (extra = {}) => ({ id: 'auth-uuid', email: 'new@example.com', full_name: 'Original', email_verified: true, firebase_uid: null, day_streak: 12, ...extra });
const password = 'Test-only-password!';

test('new customer sets password on verified UUID and reads back profile without a second signup', async () => {
  const f = fixture();
  const result = await f.complete(' NEW@example.com ', ' New Seeker ', password);
  assert.equal(result.id, 'auth-uuid'); assert.equal(result.fullName, 'New Seeker');
  assert.equal(f.state.password, password); assert.equal(f.state.session, true);
  assert.equal(f.state.writes, 1); assert.equal(f.state.profile!.password_hash, undefined);
  assert.ok(f.state.queries.filter(q => q.op === 'select').every(q => q.filters.some(([k, v]: any[]) => k === 'id' && v === 'auth-uuid')));
});
test('concurrent double submit shares completion; committed retry preserves profile and password', async () => {
  const f = fixture();
  const first = f.complete('new@example.com', 'Seeker', password);
  assert.equal(first, f.complete('new@example.com', 'Changed', 'Different-password'));
  await first;
  const retried = await f.complete('new@example.com', 'Changed', 'Different-password');
  assert.equal(retried.fullName, 'Seeker'); assert.equal(f.state.updates, 1); assert.equal(f.state.writes, 1);
});

test('cinematic registration saves validated mobile with the verified UUID and preserves it on retry', async () => {
  const f = fixture();
  await f.complete('new@example.com', 'Seeker', password, '+919876543210');
  assert.equal(f.state.profile!.mobile, '+919876543210');
  await f.complete('new@example.com', 'Changed', password, '+919999999999');
  assert.equal(f.state.profile!.mobile, '+919876543210');
  assert.equal(f.state.writes, 1);
});

test('invalid mobile cannot set a password or create a profile', async () => {
  const f = fixture();
  await assert.rejects(f.complete('new@example.com', 'Seeker', password, '123'), /mobile/);
  assert.equal(f.state.writes, 0); assert.equal(f.state.updates, 0);
});
test('existing complete profile is returned without overwriting name, progress or password', async () => {
  const f = fixture(row()); const before = { ...f.state.profile };
  const result = await f.complete('new@example.com', 'Replacement', password);
  assert.equal(result.dayStreak, 12); assert.deepEqual(f.state.profile, before); assert.equal(f.state.updates, 0);
});
test('incomplete same-UUID profile is completed without overwriting existing fields', async () => {
  const f = fixture(row({ email_verified: false, mobile: 'preserve' }));
  await f.complete('new@example.com', 'Replacement', password);
  assert.equal(f.state.profile!.full_name, 'Original'); assert.equal(f.state.profile!.email_verified, true);
  assert.equal(f.state.profile!.mobile, 'preserve'); assert.equal(f.state.profile!.day_streak, 12);
});
test('a trigger or concurrent insert under the same UUID is re-read and completed safely', async () => {
  const f = fixture(); f.state.concurrent = row({ full_name: '', email_verified: false });
  await f.complete('new@example.com', 'Seeker', password);
  assert.equal(f.state.profile!.full_name, 'Seeker'); assert.equal(f.state.profile!.email_verified, true);
});
test('profile network failure retains verified session and retries same-password response safely', async () => {
  const f = fixture(); f.state.failInsert = { code: '', message: 'Failed to fetch' };
  await assert.rejects(f.complete('new@example.com', 'Seeker', password), /retry/);
  assert.equal(f.state.session, true); assert.equal(f.state.password, password);
  f.state.failInsert = null;
  await f.complete('new@example.com', 'Seeker', password);
  assert.equal(f.state.profile!.id, 'auth-uuid');
});
test('email uniqueness conflict never merges another UUID or changes Firebase mapping', async () => {
  const f = fixture(); f.state.failInsert = { code: '23505', message: 'duplicate key violates users_email_key' };
  await assert.rejects(f.complete('new@example.com', 'Seeker', password), /another customer profile/);
  assert.equal(f.state.profile, null); assert.equal(f.state.session, true);
  const legacy = fixture(row({ firebase_uid: 'legacy-firebase-id' }));
  await assert.rejects(legacy.complete('new@example.com', 'Seeker', password), /existing account identity/);
  assert.equal(legacy.state.updates, 0); assert.equal(legacy.state.writes, 0);
});
test('RLS failures are explicit and keep registration resumable', async () => {
  const f = fixture(); f.state.failInsert = { code: '42501', message: 'new row violates row-level security policy' };
  await assert.rejects(f.complete('new@example.com', 'Seeker', password), /contact support/);
  assert.equal(f.state.session, true);
});
test('missing, unverified and mismatched sessions cannot set passwords or write profiles', async () => {
  for (const user of [null, { id: 'other', email: 'other@example.com', email_confirmed_at: 'today' }, { id: 'auth-uuid', email: 'new@example.com' }]) {
    const f = fixture(); f.state.user = user;
    await assert.rejects(f.complete('new@example.com', 'Seeker', password), /verify/);
    assert.equal(f.state.updates, 0); assert.equal(f.state.writes, 0);
  }
});
test('diagnostics include operation and code but redact secrets and omit error details', () => {
  const previous = console.error; const captured: any[] = []; console.error = (...args) => captured.push(args);
  try {
    const error = registrationFailure('password', 'auth.updateUser', { code: 'weak_password', message: `Rejected ${password} 12345678 Bearer abc-secret` }, 'auth-uuid', [password]);
    const logged = JSON.stringify(captured);
    assert.match(logged, /weak_password/); assert.match(logged, /auth.updateUser/);
    assert.ok(!logged.includes(password)); assert.doesNotMatch(logged, /12345678|abc-secret/);
    assert.doesNotMatch(error.message, /weak_password|auth-uuid/);
  } finally { console.error = previous; }
});

test('actual auth.ts entry point: OTP -> completion -> restart -> password login uses same UUID', async () => {
  const f = fixture(); (globalThis as any).__registrationClient = f.client;
  const storage = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) } });
  const compiled = await build({ entryPoints: ['src/lib/auth.ts'], bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external', define: { 'import.meta.hot': 'undefined' }, plugins: [{ name: 'registration-client', setup(b) {
    b.onResolve({ filter: /^\.\/(supabase|firebase)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path.endsWith('firebase') ? 'export const auth = { currentUser: null, authStateReady: async () => {}, signOut: async () => {} }; export const signInWithEmailAndPassword = async () => ({ user: { uid: "legacy-firebase-id", email: "legacy@example.com" } });' : 'export const supabase = globalThis.__registrationClient;', loader: 'js' }));
  } }] });
  const mod = { exports: {} as any };
  new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
  const auth = mod.exports;
  try {
    await auth.requestRegisterOtp('new@example.com');
    const token = await auth.verifyRegisterOtp('new@example.com', '12345678');
    assert.equal(await auth.getSessionUser(), null, 'incomplete startup preserves session and queues completion');
    assert.match(storage.get('sanatana_registration_draft_v1')!, /register-complete/);
    f.state.profile = row({ full_name: '', email_verified: false });
    assert.equal(await auth.getSessionUser(), null, 'partially created profiles also resume completion');
    const completed = await auth.completeRegistration('new@example.com', token, 'Seeker', password);
    assert.equal((await auth.getSessionUser()).id, completed.id);
    assert.equal((await auth.login('new@example.com', password)).id, completed.id);
    const saved = { ...f.state.profile };
    f.client.auth.signOut = async () => { f.state.session = false; return { error: null }; };
    await auth.logout();
    assert.equal(await auth.getSessionUser(), null);
    f.state.session = true;
    assert.equal((await auth.login('new@example.com', password)).id, completed.id);
    assert.deepEqual(f.state.profile, saved);
    f.client.auth.signInWithPassword = async () => ({ data: { user: null, session: null }, error: { code: 'invalid_credentials', message: 'Invalid credentials' } } as any);
    f.state.profile = row({ id: 'legacy-public-uuid', email: 'legacy@example.com', firebase_uid: 'legacy-firebase-id' });
    const queriesBeforeLegacyLogin = f.state.queries.length;
    await assert.rejects(auth.login('legacy@example.com', password), /Invalid email or password/);
    assert.equal(f.state.profile.id, 'legacy-public-uuid');
    assert.equal(f.state.queries.length, queriesBeforeLegacyLogin, 'legacy Firebase identity is not used as a login fallback');
    for (const code of ['otp_expired', 'validation_failed']) {
      f.state.otpError = { code, message: 'Invalid OTP' };
      await assert.rejects(auth.verifyRegisterOtp('new@example.com', '12345678'), /invalid or expired/);
    }
  } finally { delete (globalThis as any).__registrationClient; delete (globalThis as any).localStorage; }
});
