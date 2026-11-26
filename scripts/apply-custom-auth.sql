-- Run this in Supabase SQL Editor (Dashboard → SQL Editor → New Query)
-- Safe to run multiple times (all statements are idempotent)

-- 1. Make firebase_uid nullable so new users don't need it
ALTER TABLE public.users
  ALTER COLUMN firebase_uid DROP NOT NULL;

-- 2. Add password_hash and email_verified columns
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS password_hash  text,
  ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;

-- 3. Create auth_otps table
CREATE TABLE IF NOT EXISTS public.auth_otps (
  id         uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  email      text        NOT NULL,
  otp_hash   text        NOT NULL,
  purpose    text        NOT NULL CHECK (purpose IN ('register', 'reset')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes'),
  attempts   integer     NOT NULL DEFAULT 0,
  used       boolean     NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS auth_otps_email_purpose
  ON public.auth_otps (email, purpose, created_at DESC);

-- 4. Create sessions table
CREATE TABLE IF NOT EXISTS public.sessions (
  id         uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id    uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash text        NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sessions_user_id    ON public.sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_token_hash ON public.sessions (token_hash);

-- 5. Lock down RLS — only service_role can touch these tables
ALTER TABLE public.auth_otps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auth_otps FROM public, anon, authenticated;
GRANT  ALL ON public.auth_otps TO service_role;

ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sessions FROM public, anon, authenticated;
GRANT  ALL ON public.sessions TO service_role;
