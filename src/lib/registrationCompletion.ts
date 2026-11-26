import type { SupabaseClient } from '@supabase/supabase-js';

export interface RegistrationProfile {
  id: string; email: string; fullName: string; avatarUrl: string | null;
  dayStreak: number; booksRead: number; eventsCount: number; chantCount: number;
}
const columns = 'id,email,full_name,firebase_uid,email_verified,avatar_url,day_streak,books_read,events_count,chant_count';
type Failure = { code?: string; message?: string };

export function registrationFailure(stage: string, operation: string, error: Failure, customerId?: string, secrets: string[] = []): Error {
  // Never log response bodies, request payloads, details/hints, or credentials.
  let safeMessage = error.message || 'Request failed';
  for (const secret of secrets) if (secret) safeMessage = safeMessage.split(secret).join('[redacted]');
  const message = safeMessage
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\beyJ[A-Za-z0-9_.-]+/g, '[redacted]')
    .replace(/\b\d{6,8}\b/g, '[redacted]');
  console.error('[registration]', { stage, operation, code: error.code ?? 'unknown', message, customerId });
  const friendly = stage === 'verify-otp'
    ? 'The code is invalid or expired. Please retry or request a new code.'
    : stage === 'request-otp'
      ? 'Could not send your code. Please wait a moment and try again.'
    : error.code === '23505'
    ? 'This email is linked to another customer profile. Please sign in using your existing account or contact support. Your accounts have not been merged.'
    : error.code === '42501'
      ? 'Your verified account could not save its profile. Please contact support; your verification is preserved.'
      : stage === 'password'
        ? 'Could not set your password. Check the password requirements and retry.'
        : 'Could not complete registration. Your verification is preserved; please retry.';
  return new Error(friendly, { cause: { stage, operation, code: error.code, message } });
}

/** The OTP session already owns an Auth user. Never sign it out or sign it up again. */
export function createRegistrationCompleter(client: SupabaseClient) {
  let inFlight: Promise<RegistrationProfile> | undefined;
  let inFlightEmail = '';

  async function complete(email: string, fullName: string, password: string, mobile?: string): Promise<RegistrationProfile> {
    if (!fullName.trim() || password.length < 8) throw new Error('Enter your name and a password of at least 8 characters.');
    if (mobile !== undefined && !/^\+91[6-9]\d{9}$/.test(mobile)) throw new Error('Enter a valid Indian mobile number.');
    const { data: { user }, error } = await client.auth.getUser();
    if (error) throw registrationFailure('session', 'auth.getUser', error);
    if (!user?.id || !user.email_confirmed_at || user.email?.toLowerCase() !== email) {
      throw new Error('Please verify this email again before completing registration.');
    }
    const id = user.id;
    const checkSession = async () => {
      const { data, error } = await client.auth.getUser();
      if (error) throw registrationFailure('session', 'auth.getUser identity check', error, id);
      if (data.user?.id !== id || data.user.email?.toLowerCase() !== email) throw new Error('Your account changed. Please verify your email again.');
    };
    const read = async () => {
      const result = await client.from('users').select(columns).eq('id', id).maybeSingle();
      if (result.error) throw registrationFailure('profile-read', 'users.select by id', result.error, id);
      return result.data;
    };
    const checkOwner = (profile: Awaited<ReturnType<typeof read>>) => {
      if (profile && (profile.id !== id || profile.email?.toLowerCase() !== email || profile.firebase_uid)) {
        throw new Error('This profile uses an existing account identity. Please sign in using that account or contact support.');
      }
    };
    const isComplete = (profile: Awaited<ReturnType<typeof read>>) => !!(profile?.email_verified && profile.full_name?.trim());
    const result = (profile: NonNullable<Awaited<ReturnType<typeof read>>>): RegistrationProfile => ({
      id: profile.id, email: profile.email, fullName: profile.full_name,
      avatarUrl: profile.avatar_url ?? null, dayStreak: profile.day_streak ?? 0,
      booksRead: profile.books_read ?? 0, eventsCount: profile.events_count ?? 0, chantCount: profile.chant_count ?? 108,
    });
    let profile = await read();
    checkOwner(profile);
    // A committed retry or existing completed customer must retain their profile and password.
    await checkSession();
    if (isComplete(profile)) return result(profile!);

    const passwordResult = await client.auth.updateUser({ password });
    // A retry after a successful password write may legitimately submit the same password.
    if (passwordResult.error && passwordResult.error.code !== 'same_password') {
      throw registrationFailure('password', 'auth.updateUser', passwordResult.error, id, [password]);
    }
    await checkSession();

    if (!profile) {
      // ON CONFLICT(id) DO NOTHING handles a concurrent completion or profile trigger.
      // A different UUID with the same email remains a conflict, never an email-based merge.
      const inserted = await client.from('users').upsert({ id, email: user.email,
        full_name: fullName.trim(), email_verified: true, ...(mobile ? { mobile } : {}) }, { onConflict: 'id', ignoreDuplicates: true });
      if (inserted.error) throw registrationFailure('profile-create', 'users.insert on conflict id do nothing', inserted.error, id);
      profile = await read();
      checkOwner(profile);
    }
    if (profile && !isComplete(profile)) {
      // Compare-and-set avoids overwriting a profile completed by a concurrent request.
      const updated = await client.from('users').update({
        full_name: profile.full_name?.trim() ? profile.full_name : fullName.trim(), email_verified: true,
        ...(mobile ? { mobile } : {}),
      }).eq('id', id).is('firebase_uid', null).eq('email_verified', profile.email_verified).eq('full_name', profile.full_name);
      if (updated.error) throw registrationFailure('profile-complete', 'users.update incomplete profile by id', updated.error, id);
    }
    profile = await read();
    checkOwner(profile);
    if (!profile || !isComplete(profile)) throw new Error('Your profile could not be confirmed. Please retry to finish registration.');
    await checkSession();
    return result(profile);
  }

  return (email: string, fullName: string, password: string, mobile?: string): Promise<RegistrationProfile> => {
    const normalizedEmail = email.trim().toLowerCase();
    if (inFlight) {
      if (inFlightEmail !== normalizedEmail) return Promise.reject(new Error('Another registration is still completing. Please wait.'));
      return inFlight;
    }
    inFlightEmail = normalizedEmail;
    inFlight = complete(normalizedEmail, fullName, password, mobile).finally(() => { inFlight = undefined; inFlightEmail = ''; });
    return inFlight;
  };
}
