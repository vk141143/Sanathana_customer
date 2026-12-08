import { supabase } from './supabase';
import { createRegistrationCompleter, registrationFailure } from './registrationCompletion';
import { readRegistrationDraft, saveRegistrationDraft } from './registrationDraft';
import { createPasswordRecovery } from './passwordRecovery';


export interface CanonicalCustomerIdentity {
  customerId: string;
  legacyFirebaseUid: string | null;
}

/**
 * Resolves the customer profile from the verified Supabase Auth session.
 * The legacy Firebase UID is data-cleanup metadata, not an authentication identity.
 */
let identityRequest: Promise<CanonicalCustomerIdentity | null> | undefined;
export function resolveCanonicalCustomer(): Promise<CanonicalCustomerIdentity | null> {
  return identityRequest ??= resolveCustomer().finally(() => { identityRequest = undefined; });
}
async function resolveCustomer(): Promise<CanonicalCustomerIdentity | null> {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error('Could not restore the signed-in customer session.');
  if (!session?.user?.id) return null;
  const customerId = session.user.id;
  const { data: profile, error } = await supabase
    .from('users')
    .select('id,firebase_uid')
    .eq('id', customerId)
    .maybeSingle();
  if (error) throw new Error(`Could not resolve the signed-in customer (${error.code}).`);
  if (!profile) return null;
  return {
    customerId: String(profile.id),
    legacyFirebaseUid: typeof profile.firebase_uid === 'string' ? profile.firebase_uid : null,
  };
}

// ── Session helpers (keep localStorage key for App.tsx compatibility) ──
const SESSION_KEY = 'sanatana_session_token';
let currentAccessToken: string | null = null;
const passwordRecovery = createPasswordRecovery(supabase);
try { localStorage.removeItem(SESSION_KEY); } catch {}
// One module-owned subscription; Supabase alone persists and refreshes its session.
const { data: tokenSubscription } = supabase.auth.onAuthStateChange((event, session) => {
  currentAccessToken = session?.access_token ?? null;
  identityRequest = undefined;
  if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') passwordRecovery.clearVerification();
});
if (import.meta.hot) import.meta.hot.dispose(() => tokenSubscription.subscription.unsubscribe());
export function getSessionToken(): string | null {
  return currentAccessToken;
}
export function setSessionToken(token: string): void {
  currentAccessToken = token;
}
export function clearSessionToken(): void {
  currentAccessToken = null;
  try { localStorage.removeItem(SESSION_KEY); } catch {}
}

// ── Register: step 1 — send OTP via Supabase (uses your Resend SMTP) ──
export async function requestRegisterOtp(email: string): Promise<void> {
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true, emailRedirectTo: undefined },
  });
  if (error) throw registrationFailure('request-otp', 'auth.signInWithOtp', error);
}

// ── Register: step 2 — verify OTP, returns a verifiedToken (Supabase access token) ──
export async function verifyRegisterOtp(email: string, otp: string): Promise<string> {
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token: otp,
    type: 'email',
  });
  if (error) throw registrationFailure('verify-otp', 'auth.verifyOtp email', error, undefined, [otp]);
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error('Verification failed. Please try again.');
  return accessToken;
}

// ── Register: step 3 — save profile to public.users, set password ──
const finishRegistration = createRegistrationCompleter(supabase);
export function completeRegistration(email: string, _accessToken: string, fullName: string, password: string, mobile?: string) {
  return finishRegistration(email, fullName, password, mobile);
}

// ── Login with email + password ──
export async function login(email: string, password: string): Promise<{
  id: string; email: string; fullName: string; avatarUrl: string | null;
  dayStreak: number; booksRead: number; eventsCount: number; chantCount: number;
}> {
  passwordRecovery.clearVerification();
  // Try Supabase Auth first (new OTP-registered users)
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    if (error.code === 'invalid_credentials') throw new Error('Invalid email or password.');
    console.error('[auth] Supabase password sign-in failed:', error.code ?? 'unknown');
    throw new Error('Sign-in is temporarily unavailable. Please try again.');
  }
  if (!data.session || !data.user) {
    throw new Error('Sign-in did not establish a session. Please try again.');
  }
  setSessionToken(data.session.access_token);
  const { data: profile, error: profileError } = await supabase
    .from('users')
    .select('id,full_name,email,firebase_uid,email_verified,avatar_url,day_streak,books_read,events_count,chant_count')
    .eq('id', data.user.id)
    .maybeSingle();
  if (profileError) throw registrationFailure('profile-read', 'users.select after login', profileError, data.user.id);
  if (!profile || (!profile.firebase_uid && (!profile.email_verified || !profile.full_name?.trim()))) {
    saveRegistrationDraft({ stage: 'register-complete', email: data.user.email!, fullName: profile?.full_name ?? '', requestedAt: 0 });
    throw new Error('Your email is verified. Please finish your name and password setup.');
  }
  return {
    id: data.user.id,
    email: data.user.email!,
    fullName: profile.full_name ?? data.user.email!,
    avatarUrl: profile.avatar_url ?? null,
    dayStreak: profile.day_streak ?? 0,
    booksRead: profile.books_read ?? 0,
    eventsCount: profile.events_count ?? 0,
    chantCount: profile.chant_count ?? 108,
  };
}

// ── Forgot password: Supabase Auth recovery OTP and verified-session password update ──
export const requestForgotOtp = passwordRecovery.requestOtp;
export const verifyForgotOtp = passwordRecovery.verifyOtp;
export const resetPassword = passwordRecovery.updatePassword;
export const cancelForgotPassword = passwordRecovery.cancel;

// ── Logout ──
export async function logout(): Promise<void> {
  passwordRecovery.clearVerification();
  clearSessionToken();
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error('Sign-out could not be completed. Please try again.');
}

// ── Get current session user ──
export async function getSessionUser(): Promise<{
  id: string; email: string; fullName: string; avatarUrl: string | null;
  dayStreak: number; booksRead: number; eventsCount: number; chantCount: number;
} | null> {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  currentAccessToken = session?.access_token ?? null;
  if (!session?.user) return null;

  const { data: profile, error: profileError } = await supabase
    .from('users')
    .select('id,full_name,email,firebase_uid,email_verified,avatar_url,day_streak,books_read,events_count,chant_count')
    .eq('id', session.user.id)
    .maybeSingle();

  if (profileError) throw new Error(profileError.message);
  if (!profile || (!profile.firebase_uid && (!profile.email_verified || !profile.full_name?.trim()))) {
    if (session.user.email_confirmed_at && session.user.email) {
      const draft = readRegistrationDraft();
      saveRegistrationDraft({ stage: 'register-complete', email: session.user.email,
        fullName: profile?.full_name || (draft?.email.toLowerCase() === session.user.email.toLowerCase() ? draft.fullName : ''), requestedAt: draft?.requestedAt ?? 0 });
      return null;
    }
    throw new Error('Your existing customer profile could not be found.');
  }
  return {
    id: profile.id,
    email: session.user.email!,
    fullName: profile.full_name ?? session.user.email!,
    avatarUrl: profile?.avatar_url ?? null,
    dayStreak: profile?.day_streak ?? 0,
    booksRead: profile?.books_read ?? 0,
    eventsCount: profile?.events_count ?? 0,
    chantCount: profile?.chant_count ?? 108,
  };
}
