-- ============================================================
-- Run this in Supabase Dashboard → SQL Editor → New Query
-- Fixes users table for serverless Supabase Auth OTP flow
-- ============================================================

-- 1. Make firebase_uid nullable (new users won't have it)
ALTER TABLE public.users
  ALTER COLUMN firebase_uid DROP NOT NULL;

-- 2. Add missing columns if not already present
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS password_hash  text,
  ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;

-- 3. Allow authenticated users to read/insert/update their own row
--    (Supabase Auth sets auth.uid() = users.id after signInWithOtp)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS users_select_own   ON public.users;
DROP POLICY IF EXISTS users_insert_own   ON public.users;
DROP POLICY IF EXISTS users_update_own   ON public.users;

CREATE POLICY users_select_own ON public.users
  FOR SELECT TO authenticated USING (id = auth.uid());

CREATE POLICY users_insert_own ON public.users
  FOR INSERT TO authenticated WITH CHECK (id = auth.uid());

CREATE POLICY users_update_own ON public.users
  FOR UPDATE TO authenticated
  USING (id = auth.uid()) WITH CHECK (id = auth.uid());
