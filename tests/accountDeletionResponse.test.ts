import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  accountDeletionErrorMessage,
  parseAccountDeletionResult,
} from '../src/lib/accountDeletionResponse';

test('account deletion response preserves a pending recovery state after identity deletion', () => {
  assert.deepEqual(
    parseAccountDeletionResult({ deleted: true, recoveryPending: true }),
    { deleted: true, recoveryPending: true },
  );
});

test('account deletion response rejects success-shaped data without recovery status', () => {
  assert.throws(
    () => parseAccountDeletionResult({ deleted: true }),
    /invalid response/i,
  );
});

test('account deletion 503 surfaces known cleanup and recovery responses', () => {
  assert.equal(
    accountDeletionErrorMessage(
      503,
      { code: 'data_cleanup_failed', error: 'No sign-in identity was removed.' },
      'Fallback',
    ),
    'No sign-in identity was removed.',
  );
  assert.equal(
    accountDeletionErrorMessage(
      503,
      { code: 'deletion_recovery_pending', error: 'Sign-in cleanup is pending.' },
      'Fallback',
    ),
    'Sign-in cleanup is pending.',
  );
});

test('account deletion 503 without a known state warns against retrying blindly', () => {
  assert.match(
    accountDeletionErrorMessage(
      503,
      { code: 'deletion_status_unknown', error: 'Account deletion could not be completed.' },
      'Fallback',
    ),
    /could not be confirmed.*before trying again/i,
  );
});
