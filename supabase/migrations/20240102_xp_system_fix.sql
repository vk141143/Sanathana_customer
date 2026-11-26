-- SANATANA XP SYSTEM - FINAL SECURITY MIGRATION
-- Manual execution only. Run scripts/xp-security-pre.sql D1-D8 first.
-- Instructions and review: docs/xp-security-migration.md
-- Verification: scripts/xp-security-post.sql V1-V7.
-- Only the five policy names confirmed by the live policy inventory are changed.
-- Unknown policies, existing data, XP rules and RPC grants are preserved.
-- Firebase UID is text; user_id remains a separate Supabase UUID.

BEGIN;

-- ── 1. UNIQUE constraint on sadhana_progress.firebase_uid ────
--
-- The current finalizer uses INSERT-if-missing then UPDATE, not ON CONFLICT.
-- Retained as a one-row-per-Firebase-UID integrity safeguard.
-- Skips only when a qualifying constraint or index already exists.
--
-- Qualifying unique constraint: contype='u', exactly one key column,
--   that column is firebase_uid and the constraint is NOT DEFERRABLE.
--   Composite constraints such as UNIQUE(firebase_uid, user_id) are
--   excluded: array_length(c.conkey, 1) = 1 enforces single-column.
--
-- Qualifying unique index: indisunique, exactly one KEY column
--   (indnkeyatts = 1, not total indkey length which includes INCLUDE
--   columns), that key column is firebase_uid, the index is
--   unconditional (indpred IS NULL — partial indexes cover only a
--   subset of rows and cannot back ON CONFLICT), valid (indisvalid),
--   and ready (indisready), and not backing a DEFERRABLE constraint.
--
-- Does not delete or modify any existing rows.
-- If D2 returned duplicates this block will fail with a clear
-- constraint-violation error — resolve duplicates first.

DO $$
DECLARE
  fuid_attnum smallint;
BEGIN
  -- Resolve firebase_uid's attribute number once for index checks.
  SELECT a.attnum INTO fuid_attnum
  FROM pg_attribute a
  WHERE a.attrelid = 'public.sadhana_progress'::regclass
    AND a.attname = 'firebase_uid'
    AND NOT a.attisdropped;

  IF fuid_attnum IS NULL THEN
    RAISE EXCEPTION 'Column firebase_uid not found on sadhana_progress';
  END IF;

  -- Skip if a single-column unique constraint on firebase_uid exists.
  -- array_length(c.conkey, 1) = 1 rejects composite constraints.
  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    WHERE c.conrelid = 'public.sadhana_progress'::regclass
      AND c.contype = 'u'
      AND c.condeferrable = false
      AND array_length(c.conkey, 1) = 1
      AND c.conkey[1] = fuid_attnum
  ) THEN
    RAISE NOTICE 'Single-column unique constraint on sadhana_progress.firebase_uid already exists — skipping.';
    RETURN;
  END IF;

  -- Skip if a qualifying unique index on firebase_uid alone exists.
  -- indnkeyatts = 1  : exactly one key column (excludes INCLUDE columns).
  -- indkey[0]        : the first (and only) key column attnum.
  -- indpred IS NULL  : unconditional index (excludes partial indexes).
  -- indisvalid       : index is not marked invalid.
  -- indisready       : index is fully built and usable.
  IF EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class c  ON c.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'sadhana_progress'
      AND i.indisunique  = true
      AND i.indnkeyatts  = 1
      AND i.indkey[0]    = fuid_attnum
      AND i.indpred      IS NULL
      AND i.indisvalid   = true
      AND i.indisready   = true
      AND NOT EXISTS (
        SELECT 1
        FROM pg_constraint uc
        WHERE uc.conindid = i.indexrelid
          AND uc.condeferrable = true
      )
  ) THEN
    RAISE NOTICE 'Qualifying unique index on sadhana_progress.firebase_uid already exists — skipping.';
    RETURN;
  END IF;

  ALTER TABLE public.sadhana_progress
    ADD CONSTRAINT sadhana_progress_firebase_uid_key UNIQUE (firebase_uid);

  RAISE NOTICE 'Added UNIQUE constraint sadhana_progress_firebase_uid_key.';
END $$;

-- ── 2. Dedicated updated_at trigger function ──────────────────
--
-- Creates a dedicated function so the shared set_updated_at()
-- is never touched. SECURITY INVOKER (default).

CREATE OR REPLACE FUNCTION public.set_sadhana_progress_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sadhana_progress_updated_at ON public.sadhana_progress;
CREATE TRIGGER sadhana_progress_updated_at
  BEFORE UPDATE ON public.sadhana_progress
  FOR EACH ROW EXECUTE FUNCTION public.set_sadhana_progress_updated_at();

-- ── 3. XP balance guard trigger ───────────────────────────────
--
-- SECURITY INVOKER (default, explicitly noted).
-- current_user may be a SECURITY DEFINER caller's owner; it is not used.
--
-- Reads current_setting('request.jwt.claims', true).
-- PostgREST sets this GUC from the verified JWT signature at
-- the start of every transaction, before any SQL runs.
-- GUCs are session-scoped and survive entry into SECURITY
-- DEFINER callers (like finalize_customer_sadhana_xp) unchanged.
--
-- Trust boundary: PostgREST supplies verified request.jwt.claims.
-- Any callable routine (INVOKER or DEFINER), including indirect calls or
-- dynamic SQL, that changes this GUC can undermine that trust. Review D8.
-- The guard is defense in depth alongside RLS and restricted RPC grants.
--
-- Allow:  jwt role = 'service_role'
-- Block:  jwt role = 'authenticated', NULL, absent, malformed,
--         or any other value.
--
-- Trigger name 'xp_balance_guard' sorts after
-- 'sadhana_progress_updated_at' (x > s), so PostgreSQL fires
-- the updated_at trigger first. If the guard raises, the whole
-- statement rolls back including the updated_at change.

CREATE OR REPLACE FUNCTION public.guard_sadhana_xp_columns()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  claims_raw text;
  jwt_role   text;
BEGIN
  -- Fast path: XP columns unchanged — nothing to guard.
  IF NEW.current_xp IS NOT DISTINCT FROM OLD.current_xp
     AND NEW.total_xp IS NOT DISTINCT FROM OLD.total_xp THEN
    RETURN NEW;
  END IF;

  -- Read PostgREST-injected JWT claims.
  -- Returns NULL (not an error) when the GUC is absent.
  claims_raw := current_setting('request.jwt.claims', true);

  -- Parse the role claim. Treat any parse failure as NULL.
  BEGIN
    jwt_role := (claims_raw::jsonb) ->> 'role';
  EXCEPTION WHEN others THEN
    jwt_role := NULL;
  END;

  -- Only service_role requests may change XP balances.
  IF jwt_role = 'service_role' THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION
    'Direct modification of XP balances is not permitted. '
    'Use the authorised server-side XP function. '
    '(jwt role: %)', coalesce(jwt_role, 'absent')
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS xp_balance_guard ON public.sadhana_progress;
CREATE TRIGGER xp_balance_guard
  BEFORE UPDATE ON public.sadhana_progress
  FOR EACH ROW EXECUTE FUNCTION public.guard_sadhana_xp_columns();

-- 4. Confirmed customer policies on sadhana_progress.
-- No dynamic cleanup: unexpected policies require separate review in D4.
ALTER TABLE public.sadhana_progress ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can insert own progress" ON public.sadhana_progress;
DROP POLICY IF EXISTS "Users can update own progress" ON public.sadhana_progress;
DROP POLICY IF EXISTS "Users can view own progress" ON public.sadhana_progress;
CREATE POLICY "Users can view own progress"
  ON public.sadhana_progress
  FOR SELECT TO public
  USING (firebase_uid = (auth.jwt() ->> 'sub'));

-- 5. Confirmed customer policies on sadhana_practice_log.
-- NULL Firebase UIDs remain invisible to customer reads; no data is rewritten.
ALTER TABLE public.sadhana_practice_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can insert own practice log" ON public.sadhana_practice_log;
DROP POLICY IF EXISTS "Users can view own practice log" ON public.sadhana_practice_log;
CREATE POLICY "Users can view own practice log"
  ON public.sadhana_practice_log
  FOR SELECT TO public
  USING (firebase_uid = (auth.jwt() ->> 'sub'));

COMMIT;
