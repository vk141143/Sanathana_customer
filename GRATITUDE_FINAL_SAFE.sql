-- =============================================================================
-- GRATITUDE FEATURE — FINAL SAFE SETUP SCRIPT
-- File: GRATITUDE_FINAL_SAFE.sql
--
-- ARCHITECTURE CONTEXT
-- ====================
-- Active auth:  Supabase Auth + Resend OTP only.
-- Identity:     public.users.id = auth.uid() (always a Supabase UUID).
-- Firebase:     firebase_uid is a legacy data column only. No Firebase login
--               path exists. auth.jwt()->>'sub' is NEVER a Firebase UID.
--
-- VERIFIED SCHEMA FACTS (from dbschema.md and migration files)
-- =============================================================
-- customer_sadhana_practice_sessions original FK:
--   firebase_uid text NOT NULL REFERENCES public.users(firebase_uid) ON DELETE CASCADE
-- After migration 202612130001:
--   customer_id uuid REFERENCES public.users(id) ON DELETE CASCADE (added)
--   firebase_uid nullable (NOT NULL dropped)
-- sadhana_progress columns confirmed present: today_gratitude_done, total_gratitude_entries
-- RLS on customer_sadhana_practice_sessions: enabled (migration 202611080001)
-- Table grants: SELECT, INSERT, UPDATE to authenticated (migration 202611080001)
--
-- ROWS WHERE BOTH customer_id AND firebase_uid ARE NULL
-- =====================================================
-- The original table had firebase_uid NOT NULL, so no existing row can have
-- both NULL before this script runs. After Step 2 drops NOT NULL on firebase_uid,
-- new rows inserted with firebase_uid=null and customer_id=null would violate
-- the identity constraint added in Step 4. The constraint is added BEFORE any
-- new rows can be inserted (all within one transaction), so no such rows can
-- exist after this script completes. The checklist includes a query to verify
-- this assumption before running.
--
-- WHAT THIS SCRIPT DOES
-- =====================
-- 1. Preflight: verifies required tables exist.
-- 2. Adds customer_id column if missing.
-- 3. Makes firebase_uid nullable if still NOT NULL.
-- 4. Backfills customer_id from firebase_uid for rows with a matching user.
-- 5. Adds identity constraint (customer_id IS NOT NULL OR firebase_uid IS NOT NULL).
-- 6. Adds FK from customer_id to public.users(id) ON DELETE CASCADE.
-- 7. Creates three partial indexes for customer_id-based queries.
-- 8. Drops ALL existing RLS policies by dynamic loop and replaces with
--    customer_id = auth.uid() only. Firebase fallback removed — see below.
-- 9. Replaces guard trigger function (adds customer_id validation).
-- 10. Verifies sadhana_progress gratitude columns exist.
--
-- WHY THE FIREBASE RLS FALLBACK IS REMOVED
-- =========================================
-- Migration 202612130001 kept: OR (customer_id IS NULL AND firebase_uid = auth.jwt()->>'sub')
-- Under Supabase Auth, auth.jwt()->>'sub' is always a UUID (= auth.uid()).
-- It is NEVER a Firebase UID string. That OR branch can never match a real
-- Firebase UID row. Keeping it is misleading and adds no protection.
-- Removing it makes the policy correct and unambiguous.
-- Legacy firebase_uid-only rows (customer_id IS NULL) have no active login
-- path and cannot trigger RLS evaluation. They are retained as audit data.
--
-- ACCESS LOST BY POLICY REPLACEMENT
-- ===================================
-- Before: authenticated role could SELECT/INSERT/UPDATE rows where
--   firebase_uid = auth.jwt()->>'sub' (dead — sub is UUID, not Firebase UID)
--   OR customer_id = auth.uid() (correct path)
-- After:  authenticated role can SELECT/INSERT/UPDATE rows where
--   customer_id = auth.uid() only
-- Net change: the dead firebase_uid branch is removed. No active customer
-- loses access. service_role is unaffected by RLS.
--
-- WHAT THIS SCRIPT DOES NOT DO
-- =============================
-- Does NOT delete any customer rows.
-- Does NOT modify XP, streak, or milestone logic.
-- Does NOT create a gratitude_entries table.
-- Does NOT insert sadhana_practices rows (admin data).
-- Does NOT touch GratitudeExperience.tsx (intentionally in-memory).
--
-- SAFE TO RUN: All DDL uses IF NOT EXISTS / DO $$ guards. Idempotent.
-- =============================================================================

BEGIN;

-- ── Preflight: verify required tables and RLS status ─────────────────────────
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
  IF to_regclass('public.sadhana_progress') IS NULL THEN
    RAISE EXCEPTION 'public.sadhana_progress does not exist.';
  END IF;
  -- Verify RLS is enabled. The original migration enables it; if it was
  -- manually disabled, the new policies would be installed but not enforced.
  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.customer_sadhana_practice_sessions'::regclass
      AND relrowsecurity = true
  ) THEN
    RAISE EXCEPTION
      'RLS is not enabled on customer_sadhana_practice_sessions. '
      'Run: ALTER TABLE public.customer_sadhana_practice_sessions ENABLE ROW LEVEL SECURITY; '
      'then re-run this script.';
  END IF;
  -- Verify no rows exist with both identity columns NULL.
  -- customer_id may not exist yet (Step 1 adds it). Check only if the column
  -- already exists; if it does not, the original firebase_uid NOT NULL constraint
  -- makes both-NULL rows impossible and the check is unnecessary.
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'customer_sadhana_practice_sessions'
      AND column_name = 'customer_id'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM public.customer_sadhana_practice_sessions
      WHERE customer_id IS NULL AND firebase_uid IS NULL
      LIMIT 1
    ) THEN
      RAISE EXCEPTION
        'Rows exist with both customer_id and firebase_uid NULL. '
        'These rows would violate the identity constraint. Investigate before proceeding.';
    END IF;
  END IF;
END;
$$;

-- ── Step 1: Add customer_id column if missing ─────────────────────────────────
-- Primary identity column used by practiceSessions.ts.
-- All service-layer queries use .eq('customer_id', user.customerId).

ALTER TABLE public.customer_sadhana_practice_sessions
  ADD COLUMN IF NOT EXISTS customer_id uuid;

-- ── Step 2: Make firebase_uid nullable ────────────────────────────────────────
-- The original migration created firebase_uid NOT NULL REFERENCES public.users(firebase_uid).
-- practiceSessions.ts inserts new rows with firebase_uid = null explicitly.
-- NOTE: This relaxes a NOT NULL constraint. It does not delete or modify data.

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

-- ── Step 3: Backfill customer_id from firebase_uid ────────────────────────────
-- For legacy rows where firebase_uid matches a public.users row, populate
-- customer_id with that user's UUID. Read-only join — no data deleted.
-- Rows with no matching public.users row remain with customer_id NULL;
-- they satisfy the identity constraint via firebase_uid.
-- Rows where firebase_uid IS NULL are skipped (u.firebase_uid IS NOT NULL guard).

UPDATE public.customer_sadhana_practice_sessions AS s
SET customer_id = u.id
FROM public.users AS u
WHERE s.firebase_uid = u.firebase_uid
  AND s.customer_id IS NULL
  AND u.firebase_uid IS NOT NULL;

-- ── Step 4: Identity constraint ───────────────────────────────────────────────
-- Prevents future rows from having both identity columns NULL.
-- Existing rows: all had firebase_uid NOT NULL before Step 2, so all satisfy
-- this constraint already (firebase_uid IS NOT NULL OR customer_id IS NOT NULL).

ALTER TABLE public.customer_sadhana_practice_sessions
  DROP CONSTRAINT IF EXISTS customer_sadhana_identity_required;

ALTER TABLE public.customer_sadhana_practice_sessions
  ADD CONSTRAINT customer_sadhana_identity_required
  CHECK (customer_id IS NOT NULL OR firebase_uid IS NOT NULL);

-- ── Step 5: Foreign key from customer_id to public.users ─────────────────────
-- ON DELETE CASCADE: when a public.users row is deleted, all practice sessions
-- for that customer are automatically removed.
-- The original FK was firebase_uid -> public.users(firebase_uid). This adds
-- a second FK for the new customer_id column only.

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
-- Matches query patterns in practiceSessions.ts:
--   loadOrStart/startNew: unique (customer_id, client_session_key)
--   findLatest/one open:  unique (customer_id, practice_id) WHERE in_progress
--   loadHistory:          (customer_id, practice_id, started_at DESC)

CREATE UNIQUE INDEX IF NOT EXISTS customer_sadhana_customer_session
  ON public.customer_sadhana_practice_sessions(customer_id, client_session_key)
  WHERE customer_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS customer_sadhana_customer_one_open
  ON public.customer_sadhana_practice_sessions(customer_id, practice_id)
  WHERE customer_id IS NOT NULL AND status = 'in_progress';

CREATE INDEX IF NOT EXISTS customer_sadhana_customer_history
  ON public.customer_sadhana_practice_sessions(customer_id, practice_id, started_at DESC)
  WHERE customer_id IS NOT NULL;

-- ── Step 7: Replace ALL existing RLS policies ─────────────────────────────────
-- DESTRUCTIVE: drops all policies by dynamic loop, then installs correct ones.
-- Reason: original policies used firebase_uid = auth.jwt()->>'sub' which is
-- always a UUID under Supabase Auth, never a Firebase UID. Those policies
-- silently deny all access to current customers.
-- The dynamic loop handles any policy name, including unexpected ones from
-- partial previous runs.
-- This entire block is inside the transaction, so there is no window where
-- the table has no policies and RLS is enforced simultaneously.

DO $$
DECLARE
  v_policy record;
BEGIN
  FOR v_policy IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'customer_sadhana_practice_sessions'
  LOOP
    EXECUTE format(
      'DROP POLICY %I ON public.customer_sadhana_practice_sessions',
      v_policy.policyname
    );
  END LOOP;
END;
$$;

-- Three policies matching the three grants from migration 202611080001:
-- SELECT, INSERT, UPDATE to authenticated.
-- No DELETE policy: the original migration did not grant DELETE to authenticated,
-- and this script does not add one. Deletions happen via CASCADE or service_role.

CREATE POLICY customer_sadhana_sessions_select_own
  ON public.customer_sadhana_practice_sessions
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid());

CREATE POLICY customer_sadhana_sessions_insert_own
  ON public.customer_sadhana_practice_sessions
  FOR INSERT TO authenticated
  WITH CHECK (customer_id = auth.uid());

CREATE POLICY customer_sadhana_sessions_update_own
  ON public.customer_sadhana_practice_sessions
  FOR UPDATE TO authenticated
  USING  (customer_id = auth.uid())
  WITH CHECK (customer_id = auth.uid());

-- ── Step 8: Replace guard trigger function ────────────────────────────────────
-- DESTRUCTIVE: replaces the existing SECURITY DEFINER trigger function.
-- Original (202611080001): validates only firebase_uid, no customer_id check.
-- Replacement (202612130001): validates customer_id against public.users,
-- checks firebase_uid consistency if both supplied.
-- The new version is strictly more restrictive than the original.
-- Privileges: SECURITY DEFINER, restricted to service_role EXECUTE.
-- The trigger fires as the function owner (postgres), not the calling role.

CREATE OR REPLACE FUNCTION public.guard_customer_sadhana_practice_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  practice_category      text;
  practice_is_active     boolean;
  practice_archived_at   timestamptz;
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

-- ── Step 9: Verify sadhana_progress gratitude columns ────────────────────────
-- Confirmed present in dbschema.md. Script halts if missing.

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

COMMIT;

-- =============================================================================
-- POST-EXECUTION VERIFICATION QUERIES
-- =============================================================================

-- 1. Confirm customer_id column exists and is nullable:
-- SELECT column_name, is_nullable, data_type
-- FROM information_schema.columns
-- WHERE table_schema = 'public'
--   AND table_name = 'customer_sadhana_practice_sessions'
--   AND column_name IN ('customer_id', 'firebase_uid')
-- ORDER BY column_name;
-- Expected: customer_id nullable=YES uuid, firebase_uid nullable=YES text

-- 2. Confirm ONLY the three new policies exist:
-- SELECT policyname, cmd, qual, with_check
-- FROM pg_policies
-- WHERE schemaname = 'public'
--   AND tablename = 'customer_sadhana_practice_sessions'
-- ORDER BY policyname;
-- Expected: exactly 3 rows, all using customer_id = auth.uid()

-- 3. Confirm indexes exist:
-- SELECT indexname, indexdef FROM pg_indexes
-- WHERE schemaname = 'public'
--   AND tablename = 'customer_sadhana_practice_sessions'
--   AND indexname LIKE 'customer_sadhana_customer%'
-- ORDER BY indexname;
-- Expected: 3 rows

-- 4. Confirm identity constraint:
-- SELECT conname, pg_get_constraintdef(oid)
-- FROM pg_constraint
-- WHERE conrelid = 'public.customer_sadhana_practice_sessions'::regclass
--   AND conname = 'customer_sadhana_identity_required';

-- 5. Confirm customer_id FK:
-- SELECT conname, confdeltype
-- FROM pg_constraint
-- WHERE conrelid = 'public.customer_sadhana_practice_sessions'::regclass
--   AND conname = 'customer_sadhana_customer_fk';
-- Expected: confdeltype = 'c' (CASCADE)

-- 6. Confirm trigger:
-- SELECT tgname, tgenabled
-- FROM pg_trigger
-- WHERE tgrelid = 'public.customer_sadhana_practice_sessions'::regclass
--   AND tgname = 'customer_sadhana_session_guard';
-- Expected: tgenabled = 'O'

-- 7. Confirm active gratitude practice exists:
-- SELECT id, name, category, is_active, archived_at
-- FROM public.sadhana_practices
-- WHERE category = 'gratitude' AND is_active = true AND archived_at IS NULL;

-- 8. Count rows still without customer_id (legacy Firebase-only rows):
-- SELECT count(*) AS rows_without_customer_id
-- FROM public.customer_sadhana_practice_sessions
-- WHERE customer_id IS NULL;
-- These rows are inaccessible to current customers (no Firebase login path).
-- They satisfy the identity constraint via firebase_uid. Not deleted.

-- 9. Confirm no rows have both identity columns NULL (should be 0):
-- SELECT count(*) AS both_null
-- FROM public.customer_sadhana_practice_sessions
-- WHERE customer_id IS NULL AND firebase_uid IS NULL;
-- Expected: 0
