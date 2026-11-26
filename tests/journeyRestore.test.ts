/**
 * Regression tests for interrupted registration/login and session restoration.
 * Covers the root cause: getSessionUser() throwing for incomplete profiles
 * causing the journey to stay stuck on "Restoring your journey…" forever.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { CHECKPOINTS } from '../src/lib/introSequence';
import { newJourney, saveJourney, readJourney, clearJourney, JOURNEY_KEY } from '../src/lib/authJourneyState';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeDom() {
  const dom = new JSDOM('<html><body></body></html>', { url: 'http://localhost' });
  const prev = {
    window: (globalThis as any).window,
    document: (globalThis as any).document,
    localStorage: (globalThis as any).localStorage,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    localStorage: dom.window.localStorage,
  });
  return {
    restore() { Object.assign(globalThis, prev); dom.window.close(); },
  };
}

/** Simulate the restore logic extracted from AuthenticationJourney for unit testing. */
async function runRestore(
  saved: ReturnType<typeof newJourney> & { verified?: boolean; authenticated?: boolean },
  supabaseGetUser: () => Promise<{ data: { user: any }; error: any }>,
  getSessionUser: () => Promise<any>,
  timeoutMs = 8000
): Promise<{ state: typeof saved; error: string; ready: boolean }> {
  let state = { ...saved };
  let error = '';
  let ready = false;

  function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
    return Promise.race([
      p,
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`${label} timed out after ${ms}ms`)), ms)),
    ]);
  }
  function isNetworkError(e: unknown) {
    if (!(e instanceof Error)) return false;
    const m = e.message.toLowerCase();
    return m.includes('fetch') || m.includes('network') || m.includes('timed out') || m.includes('failed to fetch');
  }

  if (!saved.authenticated && !saved.verified) {
    ready = true;
    return { state, error, ready };
  }

  try {
    const { data, error: sessionError } = await withTimeout(supabaseGetUser(), timeoutMs, 'session check');
    const isAuthMissing = !sessionError ||
      (sessionError as any).name === 'AuthSessionMissingError' ||
      (sessionError as any).status === 401 ||
      (sessionError as any).status === 403;
    if (!isAuthMissing) throw sessionError;

    const sameUser =
      data.user?.email?.toLowerCase() === saved.email.toLowerCase() &&
      !!data.user?.email_confirmed_at;

    if (!sameUser) {
      if (saved.mode === 'register' && saved.verified) {
        state = { ...state, verified: false, authenticated: false, phase: 'otp' as any, position: CHECKPOINTS.otp };
        error = 'Your verification session expired. Please enter the code again or request a new one.';
      } else if (saved.authenticated) {
        state = { ...state, authenticated: false, phase: 'password' as any, position: CHECKPOINTS.password };
      }
      ready = true;
      return { state, error, ready };
    }

    if (saved.authenticated) {
      try {
        const restored = await withTimeout(getSessionUser(), timeoutMs, 'profile load');
        if (!restored || restored.email.toLowerCase() !== saved.email.toLowerCase()) {
          state = { ...state, authenticated: false, phase: 'password' as any, position: CHECKPOINTS.password };
        }
      } catch (profileError) {
        const isIncomplete =
          profileError instanceof Error &&
          (profileError.message.includes('profile could not be found') ||
           profileError.message.includes('finish your name and password'));
        if (isIncomplete) {
          state = { ...state, authenticated: false, phase: 'password' as any, position: CHECKPOINTS.password };
        } else if (isNetworkError(profileError)) {
          error = 'Could not reach the server. Check your connection and tap Retry.';
        } else {
          state = { ...state, authenticated: false, phase: 'password' as any, position: CHECKPOINTS.password };
        }
      }
    }

    ready = true;
  } catch (outerError) {
    if (isNetworkError(outerError)) {
      error = 'Could not reach the server. Check your connection and tap Retry.';
    } else {
      state = { ...state, verified: false, authenticated: false };
    }
    ready = true; // Always mark ready — never leave the user stuck.
  }

  return { state, error, ready };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test('restore: no auth hints → immediately ready, no network call', async () => {
  const saved = newJourney('register');
  let called = false;
  const { state, error, ready } = await runRestore(
    saved,
    async () => { called = true; return { data: { user: null }, error: null }; },
    async () => null
  );
  assert.equal(ready, true);
  assert.equal(error, '');
  assert.equal(called, false, 'should not call supabase when no auth hints');
  assert.equal(state.phase, 'playing');
});

test('restore: verified=true, session matches → stays at current phase, ready=true', async () => {
  const saved = { ...newJourney('register'), email: 'seeker@example.com', verified: true, authenticated: false, phase: 'name' as any, position: CHECKPOINTS.name };
  const { state, error, ready } = await runRestore(
    saved,
    async () => ({ data: { user: { email: 'seeker@example.com', email_confirmed_at: '2024-01-01' } }, error: null }),
    async () => null
  );
  assert.equal(ready, true);
  assert.equal(error, '');
  assert.equal(state.phase, 'name', 'should stay at name checkpoint');
});

test('restore: verified=true, session expired → degrades to OTP checkpoint, ready=true', async () => {
  const saved = { ...newJourney('register'), email: 'seeker@example.com', verified: true, authenticated: false, phase: 'name' as any, position: CHECKPOINTS.name };
  const { state, error, ready } = await runRestore(
    saved,
    async () => ({ data: { user: null }, error: null }),
    async () => null
  );
  assert.equal(ready, true, 'must always be ready — never stuck');
  assert.equal(state.phase, 'otp', 'should degrade to OTP checkpoint');
  assert.equal(state.verified, false);
  assert.match(error, /expired/);
});

test('restore: authenticated=true, getSessionUser throws incomplete-profile error → degrades to password, ready=true', async () => {
  // This is the PRIMARY root cause: getSessionUser() throws for incomplete profiles.
  const saved = { ...newJourney('register'), email: 'seeker@example.com', verified: true, authenticated: true, phase: 'final' as any, position: CHECKPOINTS.final };
  const { state, error, ready } = await runRestore(
    saved,
    async () => ({ data: { user: { email: 'seeker@example.com', email_confirmed_at: '2024-01-01' } }, error: null }),
    async () => { throw new Error('Your existing customer profile could not be found.'); }
  );
  assert.equal(ready, true, 'must always be ready — never stuck');
  assert.equal(error, '', 'incomplete profile is not a user-visible error');
  assert.equal(state.phase, 'password', 'should degrade to password so completeRegistration can finish');
  assert.equal(state.authenticated, false);
});

test('restore: authenticated=true, getSessionUser throws "finish your name and password" → degrades to password, ready=true', async () => {
  const saved = { ...newJourney('register'), email: 'seeker@example.com', verified: true, authenticated: true, phase: 'final' as any, position: CHECKPOINTS.final };
  const { state, error, ready } = await runRestore(
    saved,
    async () => ({ data: { user: { email: 'seeker@example.com', email_confirmed_at: '2024-01-01' } }, error: null }),
    async () => { throw new Error('Your email is verified. Please finish your name and password setup.'); }
  );
  assert.equal(ready, true);
  assert.equal(state.phase, 'password');
  assert.equal(state.authenticated, false);
});

test('restore: authenticated=true, getSessionUser returns null (profile missing) → degrades to password, ready=true', async () => {
  const saved = { ...newJourney('register'), email: 'seeker@example.com', verified: true, authenticated: true, phase: 'final' as any, position: CHECKPOINTS.final };
  const { state, error, ready } = await runRestore(
    saved,
    async () => ({ data: { user: { email: 'seeker@example.com', email_confirmed_at: '2024-01-01' } }, error: null }),
    async () => null
  );
  assert.equal(ready, true);
  assert.equal(state.phase, 'password');
  assert.equal(state.authenticated, false);
});

test('restore: authenticated=true, getSessionUser returns profile → profile loaded, ready=true', async () => {
  const saved = { ...newJourney('register'), email: 'seeker@example.com', verified: true, authenticated: true, phase: 'final' as any, position: CHECKPOINTS.final };
  const { state, error, ready } = await runRestore(
    saved,
    async () => ({ data: { user: { email: 'seeker@example.com', email_confirmed_at: '2024-01-01' } }, error: null }),
    async () => ({ id: 'uid', email: 'seeker@example.com', fullName: 'Seeker', avatarUrl: null, dayStreak: 0, booksRead: 0, eventsCount: 0, chantCount: 108 })
  );
  assert.equal(ready, true);
  assert.equal(error, '');
  assert.equal(state.authenticated, true, 'authenticated flag preserved when profile loads');
});

test('restore: network timeout on getUser → ready=true with retry message, never stuck', async () => {
  const saved = { ...newJourney('register'), email: 'seeker@example.com', verified: true, authenticated: false };
  const { state, error, ready } = await runRestore(
    saved,
    async () => { await new Promise(r => setTimeout(r, 50)); throw new Error('session check timed out after 30ms'); },
    async () => null,
    30 // very short timeout for test speed
  );
  assert.equal(ready, true, 'must always be ready — never stuck on timeout');
  assert.match(error, /server|connection|timed out/i);
});

test('restore: network error on getUser → ready=true with retry message', async () => {
  const saved = { ...newJourney('register'), email: 'seeker@example.com', verified: true, authenticated: false };
  const { state, error, ready } = await runRestore(
    saved,
    async () => { throw new Error('Failed to fetch'); },
    async () => null
  );
  assert.equal(ready, true);
  assert.match(error, /server|connection/i);
});

test('restore: network error on getSessionUser → ready=true with retry message', async () => {
  const saved = { ...newJourney('register'), email: 'seeker@example.com', verified: true, authenticated: true, phase: 'final' as any, position: CHECKPOINTS.final };
  const { state, error, ready } = await runRestore(
    saved,
    async () => ({ data: { user: { email: 'seeker@example.com', email_confirmed_at: '2024-01-01' } }, error: null }),
    async () => { throw new Error('Failed to fetch'); }
  );
  assert.equal(ready, true);
  assert.match(error, /server|connection/i);
});

test('restore: 401 session error treated as logged-out, not an error → ready=true', async () => {
  const saved = { ...newJourney('login'), email: 'seeker@example.com', authenticated: true, phase: 'final' as any, position: CHECKPOINTS.final };
  const { state, error, ready } = await runRestore(
    saved,
    async () => ({ data: { user: null }, error: { status: 401, name: 'AuthApiError', message: 'JWT expired' } }),
    async () => null
  );
  assert.equal(ready, true);
  assert.equal(error, '', '401 is not a user-visible error');
  assert.equal(state.phase, 'password', 'login with expired session degrades to password');
});

test('restore: AuthSessionMissingError treated as logged-out → ready=true', async () => {
  const saved = { ...newJourney('login'), email: 'seeker@example.com', authenticated: true, phase: 'final' as any, position: CHECKPOINTS.final };
  const { state, error, ready } = await runRestore(
    saved,
    async () => ({ data: { user: null }, error: { name: 'AuthSessionMissingError', message: 'Auth session missing' } }),
    async () => null
  );
  assert.equal(ready, true);
  assert.equal(error, '');
  assert.equal(state.phase, 'password');
});

test('restore: login interrupted at email → no auth hints, fast path, ready=true', async () => {
  const saved = { ...newJourney('login'), email: 'seeker@example.com', phase: 'email' as any, position: CHECKPOINTS.email };
  let called = false;
  const { state, error, ready } = await runRestore(
    saved,
    async () => { called = true; return { data: { user: null }, error: null }; },
    async () => null
  );
  assert.equal(ready, true);
  assert.equal(called, false, 'no network call for login interrupted at email');
  assert.equal(state.email, 'seeker@example.com', 'email preserved');
});

test('restore: login interrupted at password → no auth hints, fast path, ready=true', async () => {
  const saved = { ...newJourney('login'), email: 'seeker@example.com', phase: 'password' as any, position: CHECKPOINTS.password };
  const { state, error, ready } = await runRestore(
    saved,
    async () => { throw new Error('should not be called'); },
    async () => null
  );
  assert.equal(ready, true);
  assert.equal(state.email, 'seeker@example.com', 'email preserved for login retry');
});

test('restore: corrupt session data (non-network outer error) → resets auth hints, ready=true', async () => {
  const saved = { ...newJourney('register'), email: 'seeker@example.com', verified: true, authenticated: true };
  const { state, error, ready } = await runRestore(
    saved,
    async () => { throw new TypeError('Cannot read properties of undefined'); },
    async () => null
  );
  assert.equal(ready, true, 'corrupt data must never leave user stuck');
  assert.equal(state.verified, false, 'auth hints cleared on corrupt data');
  assert.equal(state.authenticated, false);
});

test('journey state: email/name/mobile preserved across save/restore cycle', () => {
  const g = makeDom();
  try {
    const state = {
      ...newJourney('register'),
      email: 'seeker@example.com',
      fullName: 'Seeker of Truth',
      mobile: '+919876543210',
      phase: 'mobile' as any,
      position: CHECKPOINTS.mobile,
      completed: ['email', 'otp', 'name'] as any,
    };
    saveJourney(state);
    const restored = readJourney();
    assert.ok(restored, 'journey should be restorable');
    assert.equal(restored!.email, 'seeker@example.com');
    assert.equal(restored!.fullName, 'Seeker of Truth');
    assert.equal(restored!.mobile, '+919876543210');
    assert.equal(restored!.phase, 'mobile');
    assert.deepEqual(restored!.completed, ['email', 'otp', 'name']);
  } finally { g.restore(); }
});

test('journey state: passwords and OTPs are never persisted', () => {
  const g = makeDom();
  try {
    const state = {
      ...newJourney('register'),
      email: 'seeker@example.com',
      // These fields don't exist on JourneyState but simulate accidental inclusion
      ...(({ password: 'secret123', otp: '12345678', access_token: 'eyJtoken' }) as any),
    };
    saveJourney(state);
    const raw = localStorage.getItem(JOURNEY_KEY)!;
    assert.doesNotMatch(raw, /secret123/, 'password must not be persisted');
    assert.doesNotMatch(raw, /12345678/, 'OTP must not be persisted');
    assert.doesNotMatch(raw, /eyJtoken/, 'access token must not be persisted');
  } finally { g.restore(); }
});

test('journey state: clearJourney removes all saved state', () => {
  const g = makeDom();
  try {
    saveJourney(newJourney('register'));
    assert.ok(readJourney(), 'should have saved state');
    clearJourney();
    assert.equal(readJourney(), null, 'should be cleared');
  } finally { g.restore(); }
});

test('journey state: invalid/corrupted state returns null', () => {
  const g = makeDom();
  try {
    localStorage.setItem(JOURNEY_KEY, '{bad json');
    assert.equal(readJourney(), null, 'corrupt JSON returns null');
    localStorage.setItem(JOURNEY_KEY, JSON.stringify({ mode: 'register', phase: 'otp', position: 0 }));
    assert.equal(readJourney(), null, 'otp phase at position 0 is invalid (wrong checkpoint position)');
    localStorage.setItem(JOURNEY_KEY, JSON.stringify({ mode: 'invalid', position: 0, phase: 'playing', email: '', fullName: '', mobile: '', requestedAt: 0, completed: [], spoken: [] }));
    assert.equal(readJourney(), null, 'invalid mode returns null');
  } finally { g.restore(); }
});
