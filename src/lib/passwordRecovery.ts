import type { SupabaseClient } from '@supabase/supabase-js';

type RecoveryAuth = Pick<SupabaseClient['auth'],
  'resetPasswordForEmail' | 'verifyOtp' | 'getUser' | 'updateUser' | 'signOut'>;

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

export function createPasswordRecovery(client: { auth: RecoveryAuth }) {
  let verifiedEmail: string | null = null;

  return {
    async requestOtp(email: string): Promise<void> {
      verifiedEmail = null;
      const normalizedEmail = normalizeEmail(email);
      if (!normalizedEmail || !normalizedEmail.includes('@')) {
        throw new Error('Enter a valid email address.');
      }

      const { error } = await client.auth.resetPasswordForEmail(normalizedEmail);
      if (error) {
        throw new Error('Could not send a reset code. Please wait a moment before trying again.');
      }
    },

    async verifyOtp(email: string, otp: string): Promise<void> {
      verifiedEmail = null;
      const normalizedEmail = normalizeEmail(email);
      const { data, error } = await client.auth.verifyOtp({
        email: normalizedEmail,
        token: otp.trim(),
        type: 'recovery',
      });

      if (error || !data.session || data.user?.email?.toLowerCase() !== normalizedEmail) {
        throw new Error('That reset code is invalid or expired. Request a new code and try again.');
      }
      verifiedEmail = normalizedEmail;
    },

    async updatePassword(email: string, password: string): Promise<{ sessionCleared: boolean }> {
      const normalizedEmail = normalizeEmail(email);
      if (!verifiedEmail || verifiedEmail !== normalizedEmail) {
        throw new Error('Verify a reset code before setting a new password.');
      }
      if (password.length < 8) {
        throw new Error('Password must be at least 8 characters.');
      }

      const { data, error } = await client.auth.getUser();
      if (error || data.user?.email?.toLowerCase() !== verifiedEmail) {
        verifiedEmail = null;
        throw new Error('Your reset session has expired. Request a new code.');
      }

      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError && updateError.code !== 'same_password') {
        throw new Error(updateError.message || 'Could not update your password.');
      }

      const { error: signOutError } = await client.auth.signOut({ scope: 'local' });
      verifiedEmail = null;
      return { sessionCleared: !signOutError };
    },

    async cancel(): Promise<void> {
      if (!verifiedEmail) return;
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw new Error('Could not close the password reset session. Please try again.');
      verifiedEmail = null;
    },

    clearVerification(): void {
      verifiedEmail = null;
    },
  };
}
