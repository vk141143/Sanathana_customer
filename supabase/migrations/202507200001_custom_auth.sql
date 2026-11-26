-- ============================================================
-- SANATANA CUSTOM AUTH MIGRATION
-- Replaces Firebase Auth with custom email+OTP+password auth.
-- Run manually. Does NOT drop firebase_uid until data is migrated.
-- ============================================================
BEGIN;

-- ── 1. Extend public.users ───────────────────────────────────
-- Make firebase_uid nullable so new customers don't need it.
ALTER TABLE public.users
  ALTER COLUMN firebase_uid DROP NOT NULL;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS password_hash   text,
  ADD COLUMN IF NOT EXISTS email_verified  boolean NOT NULL DEFAULT false;

-- ── 2. OTP table ─────────────────────────────────────────────
-- Stores hashed 6-digit OTPs for registration and password reset.
-- purpose: 'register' | 'reset'
CREATE TABLE IF NOT EXISTS public.auth_otps (
  id          uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  email       text        NOT NULL,
  otp_hash    text        NOT NULL,
  purpose     text        NOT NULL CHECK (purpose IN ('register', 'reset')),
  expires_at  timestamptz NOT NULL DEFAULT (now() + interval '10 minutes'),
  attempts    integer     NOT NULL DEFAULT 0,
  used        boolean     NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS auth_otps_email_purpose
  ON public.auth_otps (email, purpose, created_at DESC);

-- Auto-clean expired OTPs (no sensitive data leaks)
CREATE OR REPLACE FUNCTION public.cleanup_expired_otps()
RETURNS void LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog AS $$
  DELETE FROM public.auth_otps WHERE expires_at < now() - interval '1 hour';
$$;

-- ── 3. Sessions table ─────────────────────────────────────────
-- Server-issued opaque session tokens (hashed).
CREATE TABLE IF NOT EXISTS public.sessions (
  id          uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id     uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash  text        NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_seen   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sessions_user_id
  ON public.sessions (user_id);

CREATE INDEX IF NOT EXISTS sessions_token_hash
  ON public.sessions (token_hash);

-- ── 4. RLS on new tables ──────────────────────────────────────
ALTER TABLE public.auth_otps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auth_otps FROM public, anon, authenticated;
GRANT ALL ON public.auth_otps TO service_role;

ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sessions FROM public, anon, authenticated;
GRANT ALL ON public.sessions TO service_role;

-- ── 5. Tighten public.users RLS ───────────────────────────────
-- Drop the overly-permissive anon policies from supabase_users.sql
DROP POLICY IF EXISTS "Anon can insert users"   ON public.users;
DROP POLICY IF EXISTS "Anon can read users"     ON public.users;
DROP POLICY IF EXISTS "Anon can update users"   ON public.users;
DROP POLICY IF EXISTS "Users can read own data" ON public.users;
DROP POLICY IF EXISTS "Users can insert own data" ON public.users;
DROP POLICY IF EXISTS "Users can update own data" ON public.users;

-- Service role handles all user writes via backend.
-- Authenticated reads are scoped to own row by UUID.
-- The custom JWT must carry claim: { "sub": "<users.id UUID>" }
CREATE POLICY users_select_own
  ON public.users FOR SELECT TO authenticated
  USING (id = auth.uid());

CREATE POLICY users_update_own
  ON public.users FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Service role retains full access (no policy needed — bypasses RLS).

-- ── 6. Update firebase_uid-based RLS policies to also accept UUID ──
-- customer_sadhana_practice_sessions: add UUID-based policy alongside firebase_uid one
-- (firebase_uid policies remain for existing rows; new rows use UUID path via service_role)

-- ── 7. Server-side helper: verify session token ───────────────
CREATE OR REPLACE FUNCTION public.verify_session_token(p_token_hash text)
RETURNS TABLE(user_id uuid, email text, full_name text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog AS $$
BEGIN
  RETURN QUERY
    SELECT u.id, u.email, u.full_name
    FROM public.sessions s
    JOIN public.users u ON u.id = s.user_id
    WHERE s.token_hash = p_token_hash
      AND s.expires_at > now()
      AND u.email_verified = true;

  -- Touch last_seen
  UPDATE public.sessions
    SET last_seen = now()
    WHERE token_hash = p_token_hash AND expires_at > now();
END;
$$;

REVOKE ALL ON FUNCTION public.verify_session_token(text)
  FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_session_token(text) TO service_role;

COMMIT;
