import { supabase } from './supabase';
import { createRegistrationCompleter, registrationFailure } from './registrationCompletion';
import { readRegistrationDraft, saveRegistrationDraft } from './registrationDraft';


export interface CanonicalCustomerIdentity {
  customerId: string;
  firebaseUid: string | null;
  uid: string;
}

/**
 * Resolves the canonical public.users identity without using email.
 * Supabase Auth UUID is authoritative for new customers.
 * Firebase UID remains the compatibility identity for existing customers.
 */
let identityRequest: Promise<CanonicalCustomerIdentity | null> | undefined;
export function resolveCanonicalCustomer(): Promise<CanonicalCustomerIdentity | null> {
  return identityRequest ??= resolveCustomer().finally(() => { identityRequest = undefined; });
}
async function resolveCustomer(): Promise<CanonicalCustomerIdentity | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user?.id) {
    const customerId = session.user.id;
    const { data: profile, error } = await supabase
      .from('users')
      .select('id,firebase_uid')
      .eq('id', customerId)
      .maybeSingle();
    if (error) throw new Error(`Could not resolve the signed-in customer (${error.code}).`);
    // Profile row missing — user authenticated but registration incomplete; treat as signed-out
    if (!profile) return null;
    return {
      customerId: String(profile.id),
      firebaseUid: typeof profile.firebase_uid === 'string' ? profile.firebase_uid : null,
      uid: customerId,
    };
  }

  const { auth } = await import('./firebase');
  await auth.authStateReady();
  const firebaseUser = auth.currentUser;
  if (!firebaseUser) return null;
  const { data: profile, error } = await supabase
    .from('users')
    .select('id,firebase_uid')
    .eq('firebase_uid', firebaseUser.uid)
    .maybeSingle();
  if (error) throw new Error(`Could not resolve the legacy customer (${error.code}).`);
  if (!profile) throw new Error('Your existing customer profile could not be found.');
  return {
    customerId: String(profile.id),
    firebaseUid: firebaseUser.uid,
    uid: firebaseUser.uid,
  };
}

// ── Session helpers (keep localStorage key for App.tsx compatibility) ──
const SESSION_KEY = 'sanatana_session_token';
let currentAccessToken: string | null = null;
try { localStorage.removeItem(SESSION_KEY); } catch {}
// One module-owned subscription; Supabase alone persists and refreshes its session.
const { data: tokenSubscription } = supabase.auth.onAuthStateChange((_event, session) => {
  currentAccessToken = session?.access_token ?? null;
  identityRequest = undefined;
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
  // Try Supabase Auth first (new OTP-registered users)
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (!error && data.session && data.user) {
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
      fullName: profile?.full_name ?? data.user.email!,
      avatarUrl: profile?.avatar_url ?? null,
      dayStreak: profile?.day_streak ?? 0,
      booksRead: profile?.books_read ?? 0,
      eventsCount: profile?.events_count ?? 0,
      chantCount: profile?.chant_count ?? 108,
    };
  }

  // Fall back to Firebase (existing users registered before Supabase Auth migration)
  try {
    const { auth, signInWithEmailAndPassword } = await import('./firebase');
    const credential = await signInWithEmailAndPassword(auth, email, password);
    const firebaseUid = credential.user.uid;

    const { data: profile } = await supabase
      .from('users')
      .select('id,full_name,email,firebase_uid,email_verified,avatar_url,day_streak,books_read,events_count,chant_count')
      .eq('firebase_uid', firebaseUid)
      .maybeSingle();

    return {
      id: firebaseUid,
      email: credential.user.email!,
      fullName: profile?.full_name ?? credential.user.email!,
      avatarUrl: profile?.avatar_url ?? null,
      dayStreak: profile?.day_streak ?? 0,
      booksRead: profile?.books_read ?? 0,
      eventsCount: profile?.events_count ?? 0,
      chantCount: profile?.chant_count ?? 108,
    };
  } catch {
    throw new Error('Invalid email or password.');
  }
}

// ── Forgot password: step 1 — send OTP ──
export async function requestForgotOtp(email: string): Promise<void> {
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: undefined },
  });
  // Always succeed silently to prevent email enumeration
  if (error && error.message !== 'User not found') throw new Error(error.message);
}

// ── Forgot password: step 2 — verify OTP, returns access token as resetToken ──
export async function verifyForgotOtp(email: string, otp: string): Promise<string> {
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token: otp,
    type: 'email',
  });
  if (error) throw new Error(error.message);
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error('Verification failed. Please try again.');
  return accessToken;
}

// ── Forgot password: step 3 — set new password ──
export async function resetPassword(_email: string, _resetToken: string, newPassword: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw new Error(error.message);
}

// ── Logout ──
export async function logout(): Promise<void> {
  clearSessionToken();
  const { auth } = await import('./firebase');
  await Promise.all([supabase.auth.signOut(), auth.signOut()]);
}

// ── Get current session user ──
export async function getSessionUser(): Promise<{
  id: string; email: string; fullName: string; avatarUrl: string | null;
  dayStreak: number; booksRead: number; eventsCount: number; chantCount: number;
} | null> {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  currentAccessToken = session?.access_token ?? null;
  const legacyAuth = session ? null : (await import('./firebase')).auth;
  if (legacyAuth) await legacyAuth.authStateReady();
  const sessionUser = session?.user ?? legacyAuth?.currentUser;
  if (!sessionUser) return null;

  const { data: profile, error: profileError } = await supabase
    .from('users')
    .select('id,full_name,email,firebase_uid,email_verified,avatar_url,day_streak,books_read,events_count,chant_count')
    .eq(session ? 'id' : 'firebase_uid', session?.user.id ?? legacyAuth!.currentUser!.uid)
    .maybeSingle();

  if (profileError) throw new Error(profileError.message);
  if (!profile || (session && !profile.firebase_uid && (!profile.email_verified || !profile.full_name?.trim()))) {
    if (session?.user.email_confirmed_at && session.user.email) {
      const draft = readRegistrationDraft();
      saveRegistrationDraft({ stage: 'register-complete', email: session.user.email,
        fullName: profile?.full_name || (draft?.email.toLowerCase() === session.user.email.toLowerCase() ? draft.fullName : ''), requestedAt: draft?.requestedAt ?? 0 });
      return null;
    }
    throw new Error('Your existing customer profile could not be found.');
  }
  return {
    id: profile.id,
    email: sessionUser.email!,
    fullName: profile?.full_name ?? sessionUser.email!,
    avatarUrl: profile?.avatar_url ?? null,
    dayStreak: profile?.day_streak ?? 0,
    booksRead: profile?.books_read ?? 0,
    eventsCount: profile?.events_count ?? 0,
    chantCount: profile?.chant_count ?? 108,
  };
}
