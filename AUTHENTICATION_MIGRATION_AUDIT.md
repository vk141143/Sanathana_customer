# Authentication Migration Audit

## Executive Summary

The Harived codebase contains **three distinct authentication systems**, not two. Understanding all three is essential before executing any SQL or deletion logic.

---

## System 1 — Legacy Firebase Authentication (historical, existing customers)

### Status
Firebase SDK is initialized (`src/lib/firebase.ts`) but **no Firebase sign-in flow exists in the current frontend code**. There is no `signInWithEmailAndPassword`, `signInWithPopup`, or `getIdToken` call anywhere in the current source. Firebase is imported but only the app instance is exported.

### What remains
- `public.users.firebase_uid` — text column, nullable, stores the Firebase UID for customers who registered before the migration.
- `public.chant_identities.firebase_uid` — chant sessions are keyed to Firebase UID.
- `public.users_meditation_sessions.firebase_uid`, `sadhana_journeys.firebase_uid`, etc. — all legacy data tables use Firebase UID as the owner key.
- `public.sadhana_progress.firebase_uid` — dual-keyed with `user_id`.

### Current login path for legacy Firebase customers
**There is no active Firebase login path in the current frontend.** The `auth.ts` `login()` function calls `supabase.auth.signInWithPassword()` only. If a legacy Firebase customer tries to log in with their email and password, they go through Supabase Auth — which works only if their account was migrated to Supabase Auth.

### Critical finding
Legacy Firebase customers who have NOT been migrated to Supabase Auth **cannot log in at all** through the current UI. The server-side Express auth router (`server/auth/router.ts`) provides a separate login path using `public.sessions` + `password_hash`, but this is the **old custom auth system** (System 2 below), not Firebase.

---

## System 2 — Custom Express Auth (intermediate, now superseded)

### Status
**Active in the Express server (`server/auth/router.ts`) but NOT used by the current frontend.**

### How it works
1. `POST /api/auth/register/request-otp` — generates a 6-digit OTP, stores hashed in `auth_otps`, sends via Resend.
2. `POST /api/auth/register/verify-otp` — verifies OTP, issues a `verifiedToken`.
3. `POST /api/auth/register/complete` — upserts `public.users` with `password_hash`, issues opaque session token stored in `public.sessions`.
4. `POST /api/auth/login` — verifies `password_hash` via bcrypt, issues session token.
5. Session token is stored in `public.sessions` (hashed), verified by `verify_session_token()` RPC.

### Identity
- `public.users.id` (UUID) — the authoritative identity.
- `public.sessions.user_id` — FK to `public.users.id`.
- No `firebase_uid` involvement.
- No Supabase Auth involvement.

### Current frontend usage
The current `src/lib/auth.ts` does **not** call any `/api/auth/*` Express routes. It calls `supabase.auth.*` directly. The Express auth router is a **dead code path** from the perspective of the current frontend.

---

## System 3 — Supabase Auth + Resend OTP (current, new customers)

### Status
**This is the active system for all new registrations and logins.**

### How it works

#### Registration
1. `supabase.auth.signInWithOtp({ email, shouldCreateUser: true })` — Supabase sends OTP via configured Resend SMTP.
2. `supabase.auth.verifyOtp({ email, token, type: 'email' })` — verifies OTP, creates `auth.users` row, returns Supabase session.
3. `completeRegistration()` → `createRegistrationCompleter(supabase)`:
   - Calls `supabase.auth.getUser()` to verify the session.
   - Calls `supabase.auth.updateUser({ password })` to set password.
   - Upserts `public.users` with `{ id: auth.users.id, email, full_name, email_verified: true }`.
   - `firebase_uid` is explicitly checked to be NULL — a profile with `firebase_uid` set is rejected as a legacy account.

#### Login
1. `supabase.auth.signInWithPassword({ email, password })` — Supabase Auth validates credentials.
2. Profile is read from `public.users` by `id = auth.users.id`.
3. If `firebase_uid` is set on the profile, the login still succeeds (legacy customer who was migrated to Supabase Auth).

#### Session
- Supabase JWT stored in browser via `supabase.auth.onAuthStateChange`.
- `getCustomerAccessToken()` returns `session.access_token` (Supabase JWT).
- `resolveCanonicalCustomer()` reads `public.users` by `id = session.user.id`.

#### Identity
- `auth.users.id` = `public.users.id` (same UUID, enforced by upsert `onConflict: 'id'`).
- `public.users.firebase_uid` = legacy Firebase UID if migrated, NULL for new customers.

### JWT claims used by Supabase
- `auth.uid()` = `auth.users.id` (Supabase UUID).
- `auth.jwt() ->> 'sub'` = same UUID (Supabase JWT subject).
- **Firebase UIDs are NOT present in Supabase JWTs.** `auth.uid()` never returns a Firebase UID.

---

## Identity Mapping Summary

| Customer group | Login method | `auth.users.id` | `public.users.id` | `public.users.firebase_uid` | `auth.uid()` in RLS |
|---|---|---|---|---|---|
| Legacy Firebase (unmigrated) | Cannot log in via current UI | Does not exist | May exist | Set | N/A |
| Legacy Firebase (migrated to Supabase Auth) | Supabase password login | Exists | Same UUID | Set (legacy) | = `public.users.id` |
| New Supabase Auth customer | Supabase OTP + password | Exists | Same UUID | NULL | = `public.users.id` |

---

## Key Architectural Facts

1. **`auth.uid()` is always a Supabase UUID, never a Firebase UID.** Any RLS policy using `auth.uid()` only covers Supabase Auth customers.

2. **`auth.jwt() ->> 'sub'` is also always a Supabase UUID** for logged-in customers. It is not a Firebase UID.

3. **Firebase UID is stored as data** (`public.users.firebase_uid`), not as an authentication identity in Supabase.

4. **The Express auth router (System 2) is not used by the current frontend.** It is dead code from the perspective of active users. The `public.sessions` table it creates is still cleaned up by the deletion RPC.

5. **Legacy Firebase customers who were never migrated to Supabase Auth cannot use the app.** There is no active Firebase login path. This is a product decision, not a bug in the SQL.

6. **The `supabase/config.toml` sets `verify_jwt = false` for `delete-account` so browser OPTIONS preflights can reach the function.** POST requests are not privileged without gateway JWT verification: `delete-account` extracts the bearer token and calls `verifyRequestCustomer`, which validates it with Supabase Auth and requires recent authentication before any deletion RPC or Auth deletion occurs.
