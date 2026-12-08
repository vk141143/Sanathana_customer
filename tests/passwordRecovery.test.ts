import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPasswordRecovery } from '../src/lib/passwordRecovery';

function createFixture() {
  const calls = {
    resetEmails: [] as string[],
    verified: [] as Array<{ email: string; token: string; type: string }>,
    passwords: [] as string[],
    signOutScopes: [] as string[],
  };
  let verifyError: { message: string } | null = null;
  let resetError: { message: string } | null = null;
  let currentEmail = 'seeker@example.com';
  const auth = {
    resetPasswordForEmail: async (email: string) => {
      calls.resetEmails.push(email);
      return { error: resetError };
    },
    verifyOtp: async (input: { email: string; token: string; type: string }) => {
      calls.verified.push(input);
      return {
        data: {
          session: verifyError ? null : { access_token: 'recovery-session' },
          user: verifyError ? null : { email: input.email },
        },
        error: verifyError,
      };
    },
    getUser: async () => ({ data: { user: { email: currentEmail } }, error: null }),
    updateUser: async (input: { password: string }) => {
      calls.passwords.push(input.password);
      return { error: null };
    },
    signOut: async (input: { scope: string }) => {
      calls.signOutScopes.push(input.scope);
      return { error: null };
    },
  };
  return {
    calls,
    recovery: createPasswordRecovery({ auth } as unknown as Parameters<typeof createPasswordRecovery>[0]),
    setVerifyError(error: { message: string } | null) { verifyError = error; },
    setResetError(error: { message: string } | null) { resetError = error; },
    setCurrentEmail(email: string) { currentEmail = email; },
  };
}

test('password recovery sends through Supabase recovery email without account-specific errors', async () => {
  const fixture = createFixture();
  await fixture.recovery.requestOtp(' Seeker@Example.com ');
  assert.deepEqual(fixture.calls.resetEmails, ['seeker@example.com']);

  fixture.setResetError({ message: 'rate limited' });
  await assert.rejects(fixture.recovery.requestOtp('seeker@example.com'), /Could not send a reset code/);
});

test('only a verified recovery OTP session for the same email can update the password', async () => {
  const fixture = createFixture();
  await assert.rejects(fixture.recovery.updatePassword('seeker@example.com', 'new-password'), /Verify a reset code/);
  assert.deepEqual(fixture.calls.passwords, []);

  await fixture.recovery.verifyOtp('Seeker@example.com', '12345678');
  assert.deepEqual(fixture.calls.verified, [{
    email: 'seeker@example.com',
    token: '12345678',
    type: 'recovery',
  }]);

  const result = await fixture.recovery.updatePassword('seeker@example.com', 'new-password');
  assert.deepEqual(fixture.calls.passwords, ['new-password']);
  assert.deepEqual(fixture.calls.signOutScopes, ['local']);
  assert.equal(result.sessionCleared, true);
});

test('invalid or expired recovery codes fail without updating a password', async () => {
  const fixture = createFixture();
  fixture.setVerifyError({ message: 'expired code' });

  await assert.rejects(
    fixture.recovery.verifyOtp('seeker@example.com', '12345678'),
    /invalid or expired/,
  );
  assert.deepEqual(fixture.calls.passwords, []);
});

test('password update refuses a session for a different account and enforces the existing minimum', async () => {
  const fixture = createFixture();
  await fixture.recovery.verifyOtp('seeker@example.com', '12345678');

  await assert.rejects(fixture.recovery.updatePassword('someone-else@example.com', 'new-password'), /Verify a reset code/);
  await assert.rejects(fixture.recovery.updatePassword('seeker@example.com', 'short'), /at least 8 characters/);
  fixture.setCurrentEmail('someone-else@example.com');
  await assert.rejects(fixture.recovery.updatePassword('seeker@example.com', 'new-password'), /session has expired/);
  assert.deepEqual(fixture.calls.passwords, []);
});
