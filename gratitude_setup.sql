-- =============================================================================
-- GRATITUDE FEATURE — DATABASE SETUP
-- File: gratitude_setup.sql
--
-- PURPOSE:
--   Verify and complete the database objects required by the Gratitude feature.
--
-- WHAT THIS SCRIPT DOES:
--   1. Verifies migration 202611080001 (customer_sadhana_practice_sessions) exists.
--   2. Verifies migration 202612130001 (customer_id column) exists.
--   3. Adds the customer_id column and dual-identity RLS policies if missing.
--   4. Verifies sadhana_progress has today_gratitude_done and total_gratitude_entries.
--
-- WHAT THIS SCRIPT DOES NOT DO:
--   - Does NOT create a gratitude_entries table (none is needed; the feature uses
--     customer_sadhana_practice_sessions with category='gratitude').
--   - Does NOT insert the sadhana_practices row for category='gratitude' — that is
--     admin data, not a migration concern.
--   - Does NOT touch GratitudeExperience.tsx data (it is intentionally in-memory).
--
-- SAFE TO RUN:
--   All DDL uses IF NOT EXISTS / DO $$ guards. Running twice is safe.
--
-- PREREQUISITES:
--   - Migration 202611080001_customer_sadhana_practice_sessions.sql applied.
--   - Migration 202612130001_customer_activity_identity.sql applied (preferred).
--     If not applied, this script applies the equivalent changes.
-- =============================================================================

BEGIN;

-- ── Step 1: Verify base table exists ─────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.customer_sadhana_practice_sessions') IS NULL THEN
    RAISE EXCEPTION
      'Migration 202611080001 has not been applied. '
      'Run 202611080001_customer_sadhana_practice_sessions.sql first.';
  END IF;
  IF to_regclass('public.sadhana_practices') IS NULL THEN
    RAISE EXCEPTION
      'public.sadhana_practices does not exist. '
      'Ensure the Sadhana practices migration has been applied.';
  END IF;
  IF to_regclass('public.users') IS NULL THEN
    RAISE EXCEPTION 'public.users does not exist.';
  END IF;
END;
$$;

-- ── Step 2: Add customer_id column if missing ─────────────────────────────────
-- This is the primary identity column used by practiceSessions.ts.
-- Without it, all gratitude saves and loads fail for Supabase Auth customers.

ALTER TABLE public.customer_sadhana_practice_sessions
  ADD COLUMN IF NOT EXISTS customer_id uuid;

-- Make firebase_uid nullable (required for Supabase Auth-only customers).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'customer_sadhana_practice_sessions'
      AND column_name = 'firebase_uid'
      AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.customer_sadhana_practice_sessions
      ALTER COLUMN firebase_uid DROP NOT NULL;
  END IF;
END;
$$;

-- ── Step 3: Backfill customer_id from firebase_uid where possible ─────────────
UPDATE public.customer_sadhana_practice_sessions AS s
SET customer_id = u.id
FROM public.users AS u
WHERE s.firebase_uid = u.firebase_uid
  AND s.customer_id IS NULL
  AND u.firebase_uid IS NOT NULL;

-- ── Step 4: Identity constraint ───────────────────────────────────────────────
ALTER TABLE public.customer_sadhana_practice_sessions
  DROP CONSTRAINT IF EXISTS customer_sadhana_identity_required;

ALTER TABLE public.customer_sadhana_practice_sessions
  ADD CONSTRAINT customer_sadhana_identity_required
  CHECK (customer_id IS NOT NULL OR firebase_uid IS NOT NULL);

-- ── Step 5: Foreign key from customer_id to public.users ─────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.customer_sadhana_practice_sessions'::regclass
      AND conname = 'customer_sadhana_customer_fk'
  ) THEN
    ALTER TABLE public.customer_sadhana_practice_sessions
      ADD CONSTRAINT customer_sadhana_customer_fk
      FOREIGN KEY (customer_id)
      REFERENCES public.users(id)
      ON DELETE CASCADE;
  END IF;
END;
$$;

-- ── Step 6: Indexes for customer_id-based queries ─────────────────────────────
-- Used by practiceSessions.ts loadHistory(), loadOrStart(), save()

CREATE UNIQUE INDEX IF NOT EXISTS customer_sadhana_customer_session
  ON public.customer_sadhana_practice_sessions(customer_id, client_session_key)
  WHERE customer_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS customer_sadhana_customer_one_open
  ON public.customer_sadhana_practice_sessions(customer_id, practice_id)
  WHERE customer_id IS NOT NULL AND status = 'in_progress';

CREATE INDEX IF NOT EXISTS customer_sadhana_customer_history
  ON public.customer_sadhana_practice_sessions(customer_id, practice_id, started_at DESC)
  WHERE customer_id IS NOT NULL;

-- ── Step 7: RLS policies — replace firebase_uid-only policies ─────────────────
-- The original migration 202611080001 created policies using only firebase_uid.
-- These must be replaced with dual-identity policies for Supabase Auth customers.

DROP POLICY IF EXISTS customer_sadhana_sessions_select_own
  ON public.customer_sadhana_practice_sessions;
DROP POLICY IF EXISTS customer_sadhana_sessions_insert_own
  ON public.customer_sadhana_practice_sessions;
DROP POLICY IF EXISTS customer_sadhana_sessions_update_own
  ON public.customer_sadhana_practice_sessions;

CREATE POLICY customer_sadhana_sessions_select_own
  ON public.customer_sadhana_practice_sessions
  FOR SELECT TO authenticated
  USING (
    customer_id = auth.uid()
    OR (
      customer_id IS NULL
      AND firebase_uid = (auth.jwt() ->> 'sub')
    )
  );

CREATE POLICY customer_sadhana_sessions_insert_own
  ON public.customer_sadhana_practice_sessions
  FOR INSERT TO authenticated
  WITH CHECK (
    customer_id = auth.uid()
    OR (
      customer_id IS NULL
      AND firebase_uid = (auth.jwt() ->> 'sub')
    )
  );

CREATE POLICY customer_sadhana_sessions_update_own
  ON public.customer_sadhana_practice_sessions
  FOR UPDATE TO authenticated
  USING (
    customer_id = auth.uid()
    OR (
      customer_id IS NULL
      AND firebase_uid = (auth.jwt() ->> 'sub')
    )
  )
  WITH CHECK (
    customer_id = auth.uid()
    OR (
      customer_id IS NULL
      AND firebase_uid = (auth.jwt() ->> 'sub')
    )
  );

-- ── Step 8: Verify sadhana_progress has gratitude columns ─────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'sadhana_progress'
      AND column_name = 'today_gratitude_done'
  ) THEN
    RAISE EXCEPTION
      'sadhana_progress.today_gratitude_done is missing. '
      'Ensure the sadhana_progress migration has been applied.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'sadhana_progress'
      AND column_name = 'total_gratitude_entries'
  ) THEN
    RAISE EXCEPTION
      'sadhana_progress.total_gratitude_entries is missing. '
      'Ensure the sadhana_progress migration has been applied.';
  END IF;
END;
$$;

-- ── Step 9: Verify guard trigger is up to date ────────────────────────────────
-- The trigger function must handle customer_id identity validation.
-- If migration 202612130001 was applied, this is already correct.
-- We verify the trigger exists; if not, we recreate the updated version.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgname = 'customer_sadhana_session_guard'
      AND tgrelid = 'public.customer_sadhana_practice_sessions'::regclass
  ) THEN
    RAISE WARNING
      'customer_sadhana_session_guard trigger is missing. '
      'Re-applying guard trigger function.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_customer_sadhana_practice_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  practice_category text;
  practice_is_active boolean;
  practice_archived_at timestamptz;
  canonical_firebase_uid text;
BEGIN
  IF NEW.customer_id IS NOT NULL THEN
    SELECT u.firebase_uid
      INTO canonical_firebase_uid
      FROM public.users AS u
      WHERE u.id = NEW.customer_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Customer identity does not exist';
    END IF;
    IF NEW.firebase_uid IS NOT NULL
       AND NEW.firebase_uid IS DISTINCT FROM canonical_firebase_uid THEN
      RAISE EXCEPTION 'Practice session customer identities do not match';
    END IF;
  END IF;

  IF NEW.customer_id IS NULL AND NEW.firebase_uid IS NULL THEN
    RAISE EXCEPTION 'Practice session requires a customer identity';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.customer_id IS DISTINCT FROM OLD.customer_id
       OR NEW.firebase_uid IS DISTINCT FROM OLD.firebase_uid
       OR NEW.practice_id IS DISTINCT FROM OLD.practice_id
       OR NEW.category IS DISTINCT FROM OLD.category
       OR NEW.client_session_key IS DISTINCT FROM OLD.client_session_key
       OR NEW.started_at IS DISTINCT FROM OLD.started_at THEN
      RAISE EXCEPTION 'Practice session identity cannot be changed';
    END IF;
    IF OLD.status <> 'in_progress' THEN
      RAISE EXCEPTION 'Closed practice sessions cannot be changed';
    END IF;
  ELSE
    SELECT category, is_active, archived_at
      INTO practice_category, practice_is_active, practice_archived_at
      FROM public.sadhana_practices
      WHERE id = NEW.practice_id;
    IF NOT FOUND OR practice_category <> NEW.category
       OR NOT practice_is_active OR practice_archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'Practice is unavailable for new sessions';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(NEW.reflection_entries) AS entry
    WHERE char_length(entry) > 2000
  ) THEN
    RAISE EXCEPTION 'Reflection entries are too long';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS customer_sadhana_session_guard
  ON public.customer_sadhana_practice_sessions;

CREATE TRIGGER customer_sadhana_session_guard
  BEFORE INSERT OR UPDATE ON public.customer_sadhana_practice_sessions
  FOR EACH ROW EXECUTE FUNCTION public.guard_customer_sadhana_practice_session();

REVOKE ALL ON FUNCTION public.guard_customer_sadhana_practice_session()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_customer_sadhana_practice_session()
  TO service_role;

COMMIT;

-- =============================================================================
-- POST-MIGRATION VERIFICATION
-- Run these queries after applying this script to confirm correctness.
-- =============================================================================

-- 1. Confirm customer_id column exists and is nullable:
-- SELECT column_name, is_nullable, data_type
-- FROM information_schema.columns
-- WHERE table_schema = 'public'
--   AND table_name = 'customer_sadhana_practice_sessions'
--   AND column_name IN ('customer_id', 'firebase_uid');

-- 2. Confirm RLS policies exist:
-- SELECT policyname, cmd, roles
-- FROM pg_policies
-- WHERE schemaname = 'public'
--   AND tablename = 'customer_sadhana_practice_sessions';

-- 3. Confirm indexes exist:
-- SELECT indexname FROM pg_indexes
-- WHERE schemaname = 'public'
--   AND tablename = 'customer_sadhana_practice_sessions'
--   AND indexname LIKE 'customer_sadhana_customer%';

-- 4. Confirm identity constraint exists:
-- SELECT conname FROM pg_constraint
-- WHERE conrelid = 'public.customer_sadhana_practice_sessions'::regclass
--   AND conname = 'customer_sadhana_identity_required';

-- 5. Confirm an active gratitude practice exists (admin data check):
-- SELECT id, name, category, is_active, archived_at
-- FROM public.sadhana_practices
-- WHERE category = 'gratitude' AND is_active = true AND archived_at IS NULL;
-- (If this returns 0 rows, create the practice via the admin panel.)
