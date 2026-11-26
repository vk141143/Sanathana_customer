-- ============================================================
-- STREAK ENGINE — MIGRATION
-- File: supabase/migrations/202612120001_streak_engine.sql
--
-- DO NOT EXECUTE AUTOMATICALLY. Review and apply manually.
-- Run after 202612100001_spiritual_growth_system.sql,
-- 202612110001_spiritual_growth_corrections.sql, and the customer
-- Sadhana / XP migrations.
-- ADDITIVE ONLY — no existing tables or customer data are dropped.
--
-- Calendar-date strategy:
--   Convert each qualifying source timestamp using the customer's
--   sadhana_xp.accounts.timezone. Ignore timestamps after the captured
--   server time and dates later than today in that timezone.
--
-- Identity note:
--   This migration retains firebase_uid because the existing award and
--   activity tables use it. It supports legacy users with a Firebase UID;
--   it does not make the award table suitable as the identity store for
--   new custom-auth users whose firebase_uid is NULL.
-- ============================================================

BEGIN;

-- ── 1. Add streak metadata to existing awards ────────────────────────────────
-- Existing unique constraint spiritual_milestone_one_per_user
-- (firebase_uid, milestone_code) remains the duplicate-award guard.
-- spiritual_milestone_user_time already supports customer/time reads;
-- this additional index supports category-filtered customer reads.

ALTER TABLE public.spiritual_milestone_awards
  ADD COLUMN IF NOT EXISTS streak_category text
    CHECK (streak_category IN (
      'sadhana', 'meditation', 'japa', 'mantra',
      'gratitude', 'scripture_reading', 'chant'
    ));

ALTER TABLE public.spiritual_milestone_awards
  ADD COLUMN IF NOT EXISTS required_streak integer
    CHECK (required_streak > 0);

CREATE INDEX IF NOT EXISTS spiritual_milestone_category_idx
  ON public.spiritual_milestone_awards
    (firebase_uid, streak_category, achieved_at DESC);

-- ── 2. Restrict existing award reads to the owning customer ──────────────────
-- Legacy Firebase JWTs use firebase_uid as sub. Custom-auth JWTs use the
-- existing public.users.id UUID as sub; this policy maps only through that
-- existing identity row and never through email.

DROP POLICY IF EXISTS spiritual_milestones_select_own
  ON public.spiritual_milestone_awards;

CREATE POLICY spiritual_milestones_select_own
  ON public.spiritual_milestone_awards
  FOR SELECT TO authenticated
  USING (
    firebase_uid = (auth.jwt() ->> 'sub')
    OR EXISTS (
      SELECT 1
      FROM public.users AS u
      WHERE u.firebase_uid = spiritual_milestone_awards.firebase_uid
        AND u.id::text = (auth.jwt() ->> 'sub')
    )
  );

-- security_invoker makes the view subject to the caller's grants and the
-- underlying table's RLS policy, rather than the view owner's privileges.
CREATE OR REPLACE VIEW public.customer_streak_milestones
  WITH (security_invoker = true)
AS
  SELECT
    id,
    firebase_uid,
    milestone_code,
    milestone_name,
    description,
    streak_category,
    required_streak,
    achieved_at,
    evidence_kind,
    evidence_value
  FROM public.spiritual_milestone_awards
  WHERE streak_category IS NOT NULL;

REVOKE ALL PRIVILEGES ON TABLE public.customer_streak_milestones
  FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.customer_streak_milestones TO authenticated;

-- ── 3. Verify and award consecutive-day milestones ───────────────────────────
-- Service-role only. Uses source records, not client-supplied streak totals.
-- The verified value is the longest historical run of consecutive qualifying
-- customer-local calendar dates. A missed date splits a run; earlier longer
-- runs remain valid for one-time milestone awards.

CREATE OR REPLACE FUNCTION public.award_streak_milestone(
  p_firebase_uid    text,
  p_code            text,
  p_name            text,
  p_description     text,
  p_category        text,
  p_required_streak integer
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_customer_id           uuid;
  v_timezone              text;
  v_now                   timestamptz := clock_timestamp();
  v_today                 date;
  v_id                    uuid;
  v_existing_id           uuid;
  v_existing_name         text;
  v_existing_description  text;
  v_existing_category     text;
  v_existing_required     integer;
  v_longest               integer := 0;
BEGIN
  IF p_firebase_uid IS NULL
     OR p_firebase_uid = ''
     OR p_firebase_uid <> btrim(p_firebase_uid) THEN
    RAISE EXCEPTION 'Firebase UID is required';
  END IF;

  IF p_code IS NULL
     OR p_code !~ '^[a-z0-9][a-z0-9_-]{0,99}$' THEN
    RAISE EXCEPTION 'Invalid milestone code';
  END IF;

  IF p_name IS NULL
     OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Milestone name must contain 1 to 120 characters';
  END IF;

  IF p_description IS NULL OR char_length(p_description) > 500 THEN
    RAISE EXCEPTION 'Milestone description must contain at most 500 characters';
  END IF;

  IF p_category IS NULL OR p_category NOT IN (
    'sadhana', 'meditation', 'japa', 'mantra',
    'gratitude', 'scripture_reading', 'chant'
  ) THEN
    RAISE EXCEPTION 'Invalid streak category';
  END IF;

  IF p_required_streak IS NULL OR p_required_streak <= 0 THEN
    RAISE EXCEPTION 'Required streak must be a positive integer';
  END IF;

  SELECT u.id
    INTO v_customer_id
    FROM public.users AS u
    WHERE u.firebase_uid = p_firebase_uid;

  IF v_customer_id IS NULL THEN
    RAISE EXCEPTION 'User not found for streak milestone award';
  END IF;

  SELECT a.timezone
    INTO v_timezone
    FROM sadhana_xp.accounts AS a
    WHERE a.customer_id = v_customer_id;

  IF v_timezone IS NULL
     OR NOT EXISTS (
       SELECT 1
       FROM pg_catalog.pg_timezone_names AS tz
       WHERE tz.name = v_timezone
     ) THEN
    RAISE EXCEPTION 'Customer timezone is not configured or is invalid';
  END IF;

  v_today := (v_now AT TIME ZONE v_timezone)::date;

  -- Preserve idempotency for existing awards, but never treat an award with
  -- another category or definition as a successful retry.
  SELECT a.id, a.milestone_name, a.description,
         a.streak_category, a.required_streak
    INTO v_existing_id, v_existing_name, v_existing_description,
         v_existing_category, v_existing_required
    FROM public.spiritual_milestone_awards AS a
    WHERE a.firebase_uid = p_firebase_uid
      AND a.milestone_code = p_code;

  IF FOUND THEN
    IF v_existing_name IS DISTINCT FROM btrim(p_name)
       OR v_existing_description IS DISTINCT FROM p_description
       OR v_existing_category IS DISTINCT FROM p_category
       OR v_existing_required IS DISTINCT FROM p_required_streak THEN
      RAISE EXCEPTION
        'Existing milestone award conflicts with the requested definition';
    END IF;
    RETURN v_existing_id;
  END IF;

  -- Build customer-local activity dates from the existing sources. Sadhana
  -- intentionally includes only meditation, japa, mantra, and gratitude.
  WITH activity_timestamps AS (
    SELECT m.started_at AS occurred_at
      FROM public.user_meditation_sessions AS m
      WHERE m.firebase_uid = p_firebase_uid
        AND m.status = 'completed'
        AND p_category IN ('sadhana', 'meditation')

    UNION ALL

    SELECT s.completed_at AS occurred_at
      FROM public.customer_sadhana_practice_sessions AS s
      WHERE s.firebase_uid = p_firebase_uid
        AND s.status = 'completed'
        AND s.completed_at IS NOT NULL
        AND (
          s.category = p_category
          OR (
            p_category = 'sadhana'
            AND s.category IN ('japa', 'mantra', 'gratitude')
          )
        )

    UNION ALL

    SELECT cs.started_at AS occurred_at
      FROM public.chant_sessions AS cs
      JOIN public.chant_identities AS ci
        ON ci.id = cs.user_id
      WHERE ci.firebase_uid = p_firebase_uid
        AND cs.status = 'completed'
        AND p_category = 'chant'
  ),
  activity_days AS (
    SELECT DISTINCT (atx.occurred_at AT TIME ZONE v_timezone)::date AS activity_date
      FROM activity_timestamps AS atx
      WHERE atx.occurred_at <= v_now
        AND (atx.occurred_at AT TIME ZONE v_timezone)::date <= v_today
  ),
  dated_runs AS (
    SELECT activity_date,
           activity_date
             - row_number() OVER (ORDER BY activity_date)::integer AS run_key
      FROM activity_days
  ),
  run_lengths AS (
    SELECT count(*)::integer AS run_length
      FROM dated_runs
      GROUP BY run_key
  )
  SELECT COALESCE(max(run_length), 0)
    INTO v_longest
    FROM run_lengths;

  IF v_longest < p_required_streak THEN
    RAISE EXCEPTION
      'Milestone % requires % consecutive qualifying days; longest verified run is %',
      p_code, p_required_streak, v_longest;
  END IF;

  -- The pre-existing unique constraint is the concurrency guard. A losing
  -- concurrent insert reads and validates the winner rather than returning an
  -- award for a different milestone definition.
  INSERT INTO public.spiritual_milestone_awards (
    firebase_uid,
    milestone_code,
    milestone_name,
    description,
    streak_category,
    required_streak,
    evidence_kind,
    evidence_value
  ) VALUES (
    p_firebase_uid,
    p_code,
    btrim(p_name),
    p_description,
    p_category,
    p_required_streak,
    'sadhana_streak',
    p_required_streak
  )
  ON CONFLICT ON CONSTRAINT spiritual_milestone_one_per_user DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  SELECT a.id, a.milestone_name, a.description,
         a.streak_category, a.required_streak
    INTO v_existing_id, v_existing_name, v_existing_description,
         v_existing_category, v_existing_required
    FROM public.spiritual_milestone_awards AS a
    WHERE a.firebase_uid = p_firebase_uid
      AND a.milestone_code = p_code;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Concurrent milestone award could not be resolved';
  END IF;

  IF v_existing_name IS DISTINCT FROM btrim(p_name)
     OR v_existing_description IS DISTINCT FROM p_description
     OR v_existing_category IS DISTINCT FROM p_category
     OR v_existing_required IS DISTINCT FROM p_required_streak THEN
    RAISE EXCEPTION
      'Concurrent milestone award conflicts with the requested definition';
  END IF;

  RETURN v_existing_id;
END;
$$;

REVOKE ALL ON FUNCTION
  public.award_streak_milestone(text, text, text, text, text, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
  public.award_streak_milestone(text, text, text, text, text, integer)
  TO service_role;

-- ── 4. Safely classify known legacy Sadhana awards ───────────────────────────
-- Preserve award rows; only populate the newly added metadata.

UPDATE public.spiritual_milestone_awards
SET streak_category = 'sadhana',
    required_streak = CASE milestone_code
      WHEN 'first_sadhana_day' THEN 1
      WHEN 'sadhana_7_days'    THEN 7
      WHEN 'sadhana_30_days'   THEN 30
      ELSE NULL
    END
WHERE milestone_code IN (
    'first_sadhana_day', 'sadhana_7_days', 'sadhana_30_days'
  )
  AND streak_category IS NULL;

COMMIT;
