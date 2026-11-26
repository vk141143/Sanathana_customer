-- ============================================================
-- CUSTOMER ACTIVITY IDENTITY — ADDITIVE MIGRATION
-- File: supabase/migrations/202612130001_customer_activity_identity.sql
--
-- DO NOT EXECUTE AUTOMATICALLY.
-- Run only after 202612120001_streak_engine.sql.
--
-- Purpose:
--   Preserve existing Firebase-owned rows and add public.users.id UUID
--   ownership for new Supabase Auth customers.
--   No email-based mapping and no existing-row rewrite/delivery loss.
-- ============================================================

BEGIN;

-- ── 0. Own-row Supabase Auth profile policy ─────────────────────────────────
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS users_select_own ON public.users;
DROP POLICY IF EXISTS users_insert_own ON public.users;
DROP POLICY IF EXISTS users_update_own ON public.users;

CREATE POLICY users_select_own
  ON public.users
  FOR SELECT TO authenticated
  USING (id = auth.uid());

CREATE POLICY users_insert_own
  ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());

CREATE POLICY users_update_own
  ON public.users
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- ── 1. Existing Sadhana practice sessions ────────────────────────────────────
ALTER TABLE public.customer_sadhana_practice_sessions
  ADD COLUMN IF NOT EXISTS customer_id uuid;

ALTER TABLE public.customer_sadhana_practice_sessions
  ALTER COLUMN firebase_uid DROP NOT NULL;

UPDATE public.customer_sadhana_practice_sessions AS s
SET customer_id = u.id
FROM public.users AS u
WHERE s.firebase_uid = u.firebase_uid
  AND s.customer_id IS NULL;

ALTER TABLE public.customer_sadhana_practice_sessions
  DROP CONSTRAINT IF EXISTS customer_sadhana_identity_required;
ALTER TABLE public.customer_sadhana_practice_sessions
  ADD CONSTRAINT customer_sadhana_identity_required
  CHECK (customer_id IS NOT NULL OR firebase_uid IS NOT NULL);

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
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS customer_sadhana_customer_session
  ON public.customer_sadhana_practice_sessions(customer_id, client_session_key)
  WHERE customer_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS customer_sadhana_customer_one_open
  ON public.customer_sadhana_practice_sessions(customer_id, practice_id)
  WHERE customer_id IS NOT NULL AND status = 'in_progress';

CREATE INDEX IF NOT EXISTS customer_sadhana_customer_history
  ON public.customer_sadhana_practice_sessions(customer_id, practice_id, started_at DESC)
  WHERE customer_id IS NOT NULL;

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

-- ── 2. Existing milestone awards ─────────────────────────────────────────────
ALTER TABLE public.spiritual_milestone_awards
  ADD COLUMN IF NOT EXISTS customer_id uuid;

ALTER TABLE public.spiritual_milestone_awards
  ALTER COLUMN firebase_uid DROP NOT NULL;

UPDATE public.spiritual_milestone_awards AS a
SET customer_id = u.id
FROM public.users AS u
WHERE a.firebase_uid = u.firebase_uid
  AND a.customer_id IS NULL;

ALTER TABLE public.spiritual_milestone_awards
  DROP CONSTRAINT IF EXISTS spiritual_milestone_identity_required;
ALTER TABLE public.spiritual_milestone_awards
  ADD CONSTRAINT spiritual_milestone_identity_required
  CHECK (customer_id IS NOT NULL OR firebase_uid IS NOT NULL);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.spiritual_milestone_awards'::regclass
      AND conname = 'spiritual_milestone_customer_fk'
  ) THEN
    ALTER TABLE public.spiritual_milestone_awards
      ADD CONSTRAINT spiritual_milestone_customer_fk
      FOREIGN KEY (customer_id)
      REFERENCES public.users(id)
      ON DELETE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS spiritual_milestone_customer_one_per_user
  ON public.spiritual_milestone_awards(customer_id, milestone_code)
  WHERE customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS spiritual_milestone_customer_category_idx
  ON public.spiritual_milestone_awards(customer_id, streak_category, achieved_at DESC)
  WHERE customer_id IS NOT NULL;

DROP POLICY IF EXISTS spiritual_milestones_select_own
  ON public.spiritual_milestone_awards;

CREATE POLICY spiritual_milestones_select_own
  ON public.spiritual_milestone_awards
  FOR SELECT TO authenticated
  USING (
    customer_id = auth.uid()
    OR (
      customer_id IS NULL
      AND firebase_uid = (auth.jwt() ->> 'sub')
    )
  );

COMMIT;
