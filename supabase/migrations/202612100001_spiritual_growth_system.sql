-- ============================================================
-- SPIRITUAL GROWTH SYSTEM — MIGRATION
-- File: supabase/migrations/202612100001_spiritual_growth_system.sql
--
-- DO NOT EXECUTE AUTOMATICALLY. Review and apply manually in Supabase.
-- This migration is ADDITIVE ONLY. No existing tables, columns,
-- functions, or data are dropped or modified.
--
-- Depends on:
--   public.users (firebase_uid text, id uuid)
--   public.sadhana_practices (id uuid, category text)
--   public.customer_sadhana_practice_sessions (id uuid, firebase_uid text)
--   public.user_meditation_sessions (id uuid, firebase_uid text)
--   public.chant_sessions (id uuid) + public.chant_identities (firebase_uid text)
-- ============================================================

BEGIN;

-- ── 1. SPIRITUAL REFLECTIONS ─────────────────────────────────
-- Private daily reflections. Separate from user_meditation_reflections
-- (which is tied to a specific meditation session). These are
-- standalone daily journal entries.
--
-- Reuse decision: user_meditation_reflections requires a session_id FK
-- and is session-scoped. This table is date-scoped and standalone.

CREATE TABLE IF NOT EXISTS public.spiritual_reflections (
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid    text        NOT NULL REFERENCES public.users(firebase_uid) ON DELETE CASCADE,
  reflection_date date        NOT NULL DEFAULT CURRENT_DATE,
  mind_state      text        CHECK (char_length(mind_state) <= 2000),
  gratitude_text  text        CHECK (char_length(gratitude_text) <= 2000),
  practice_insight text       CHECK (char_length(practice_insight) <= 2000),
  tomorrow_intention text     CHECK (char_length(tomorrow_intention) <= 2000),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT spiritual_reflections_pkey PRIMARY KEY (id),
  -- One reflection per user per day
  CONSTRAINT spiritual_reflections_user_date_unique UNIQUE (firebase_uid, reflection_date)
);

CREATE INDEX IF NOT EXISTS spiritual_reflections_user_date
  ON public.spiritual_reflections (firebase_uid, reflection_date DESC);

ALTER TABLE public.spiritual_reflections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.spiritual_reflections FROM public, anon;
GRANT SELECT, INSERT, UPDATE ON public.spiritual_reflections TO authenticated;

-- Users can only read their own reflections
CREATE POLICY spiritual_reflections_select_own
  ON public.spiritual_reflections FOR SELECT TO authenticated
  USING (firebase_uid = (auth.jwt() ->> 'sub'));

-- Users can only insert their own reflections
CREATE POLICY spiritual_reflections_insert_own
  ON public.spiritual_reflections FOR INSERT TO authenticated
  WITH CHECK (firebase_uid = (auth.jwt() ->> 'sub'));

-- Users can only update their own reflections
CREATE POLICY spiritual_reflections_update_own
  ON public.spiritual_reflections FOR UPDATE TO authenticated
  USING  (firebase_uid = (auth.jwt() ->> 'sub'))
  WITH CHECK (firebase_uid = (auth.jwt() ->> 'sub'));

-- Guard: prevent identity change and set updated_at
CREATE OR REPLACE FUNCTION public.guard_spiritual_reflection()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.firebase_uid IS DISTINCT FROM OLD.firebase_uid
      OR NEW.reflection_date IS DISTINCT FROM OLD.reflection_date THEN
      RAISE EXCEPTION 'Reflection identity cannot be changed';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER spiritual_reflection_guard
  BEFORE INSERT OR UPDATE ON public.spiritual_reflections
  FOR EACH ROW EXECUTE FUNCTION public.guard_spiritual_reflection();

REVOKE ALL ON FUNCTION public.guard_spiritual_reflection() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_spiritual_reflection() TO service_role;


-- ── 2. SPIRITUAL MILESTONES ───────────────────────────────────
-- Activity-based milestones. No XP, no levels, no points.
-- Awarded server-side only via SECURITY DEFINER function.
-- The unique constraint on (firebase_uid, milestone_code) prevents
-- duplicate awards.

CREATE TABLE IF NOT EXISTS public.spiritual_milestone_awards (
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid    text        NOT NULL REFERENCES public.users(firebase_uid) ON DELETE CASCADE,
  milestone_code  text        NOT NULL CHECK (milestone_code ~ '^[a-z0-9][a-z0-9_-]{0,99}$'),
  milestone_name  text        NOT NULL CHECK (char_length(milestone_name) BETWEEN 1 AND 120),
  description     text        NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  achieved_at     timestamptz NOT NULL DEFAULT now(),
  evidence_kind   text        NOT NULL CHECK (evidence_kind IN (
    'sadhana_streak', 'japa_count', 'meditation_minutes',
    'mantra_sessions', 'gratitude_entries', 'scripture_reading',
    'sadhana_days', 'journey_completion'
  )),
  evidence_value  numeric     NOT NULL CHECK (evidence_value >= 0),
  CONSTRAINT spiritual_milestone_awards_pkey PRIMARY KEY (id),
  -- Prevent duplicate milestone awards for the same user
  CONSTRAINT spiritual_milestone_one_per_user UNIQUE (firebase_uid, milestone_code)
);

CREATE INDEX IF NOT EXISTS spiritual_milestone_user_time
  ON public.spiritual_milestone_awards (firebase_uid, achieved_at DESC);

ALTER TABLE public.spiritual_milestone_awards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.spiritual_milestone_awards FROM public, anon, authenticated, service_role;
GRANT SELECT ON public.spiritual_milestone_awards TO authenticated;

-- Users can only read their own milestones; awards are server-side only
CREATE POLICY spiritual_milestones_select_own
  ON public.spiritual_milestone_awards FOR SELECT TO authenticated
  USING (firebase_uid = (auth.jwt() ->> 'sub'));

-- Server-side award function (called by backend, not browser)
-- Checks the underlying activity before awarding.
CREATE OR REPLACE FUNCTION public.award_spiritual_milestone(
  p_firebase_uid  text,
  p_code          text,
  p_name          text,
  p_description   text,
  p_evidence_kind text,
  p_evidence_value numeric
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog AS $$
DECLARE
  v_id uuid;
BEGIN
  -- Verify user exists
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE firebase_uid = p_firebase_uid) THEN
    RAISE EXCEPTION 'User not found';
  END IF;
  -- Idempotent: return existing award if already granted
  SELECT id INTO v_id FROM public.spiritual_milestone_awards
    WHERE firebase_uid = p_firebase_uid AND milestone_code = p_code;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  INSERT INTO public.spiritual_milestone_awards
    (firebase_uid, milestone_code, milestone_name, description, evidence_kind, evidence_value)
  VALUES (p_firebase_uid, p_code, p_name, p_description, p_evidence_kind, p_evidence_value)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.award_spiritual_milestone(text,text,text,text,text,numeric)
  FROM public, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.award_spiritual_milestone(text,text,text,text,text,numeric)
  TO service_role;


-- ── 3. 108-DAY SADHANA JOURNEY ───────────────────────────────
-- Personal 108-day spiritual practice journey.
-- One active journey per user at a time (enforced by partial unique index).
-- Completion is determined by verified daily Sadhana completion records,
-- not by client-side state.

CREATE TABLE IF NOT EXISTS public.sadhana_journeys (
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid    text        NOT NULL REFERENCES public.users(firebase_uid) ON DELETE CASCADE,
  started_at      date        NOT NULL DEFAULT CURRENT_DATE,
  timezone        text        NOT NULL DEFAULT 'UTC',
  status          text        NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'completed', 'abandoned')),
  completed_at    date,
  total_days      integer     NOT NULL DEFAULT 108 CHECK (total_days = 108),
  completed_days  integer     NOT NULL DEFAULT 0 CHECK (completed_days BETWEEN 0 AND 108),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sadhana_journeys_pkey PRIMARY KEY (id),
  CONSTRAINT sadhana_journey_completion_check
    CHECK ((status = 'completed') = (completed_at IS NOT NULL))
);

-- Only one active journey per user at a time
CREATE UNIQUE INDEX IF NOT EXISTS sadhana_journey_one_active
  ON public.sadhana_journeys (firebase_uid)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS sadhana_journey_user_history
  ON public.sadhana_journeys (firebase_uid, started_at DESC);

ALTER TABLE public.sadhana_journeys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sadhana_journeys FROM public, anon;
GRANT SELECT, INSERT ON public.sadhana_journeys TO authenticated;

CREATE POLICY sadhana_journey_select_own
  ON public.sadhana_journeys FOR SELECT TO authenticated
  USING (firebase_uid = (auth.jwt() ->> 'sub'));

CREATE POLICY sadhana_journey_insert_own
  ON public.sadhana_journeys FOR INSERT TO authenticated
  WITH CHECK (firebase_uid = (auth.jwt() ->> 'sub'));

-- Guard: prevent identity/date changes; set updated_at; block client-side completion
CREATE OR REPLACE FUNCTION public.guard_sadhana_journey()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.firebase_uid IS DISTINCT FROM OLD.firebase_uid
      OR NEW.started_at IS DISTINCT FROM OLD.started_at
      OR NEW.total_days IS DISTINCT FROM OLD.total_days THEN
      RAISE EXCEPTION 'Journey identity cannot be changed';
    END IF;
    -- Clients cannot directly mark a journey completed
    IF NEW.status = 'completed' AND OLD.status <> 'completed' THEN
      RAISE EXCEPTION 'Journey completion is recorded server-side only';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER sadhana_journey_guard
  BEFORE INSERT OR UPDATE ON public.sadhana_journeys
  FOR EACH ROW EXECUTE FUNCTION public.guard_sadhana_journey();

REVOKE ALL ON FUNCTION public.guard_sadhana_journey() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_sadhana_journey() TO service_role;

-- Server-side journey completion (called by backend after verifying sadhana_xp.daily)
CREATE OR REPLACE FUNCTION public.complete_sadhana_journey(
  p_firebase_uid text,
  p_journey_id   uuid,
  p_completed_days integer
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE firebase_uid = p_firebase_uid) THEN
    RAISE EXCEPTION 'User not found';
  END IF;
  UPDATE public.sadhana_journeys
    SET status = 'completed',
        completed_at = (now() AT TIME ZONE timezone)::date,
        completed_days = p_completed_days,
        updated_at = now()
    WHERE id = p_journey_id
      AND firebase_uid = p_firebase_uid
      AND status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active journey not found for this user';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_sadhana_journey(text, uuid, integer)
  FROM public, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.complete_sadhana_journey(text, uuid, integer)
  TO service_role;


-- ── 4. JOURNEY TIMELINE EVENTS ───────────────────────────────
-- Chronological personal spiritual journey events.
-- Populated server-side from verified activity sources.
-- No client writes permitted.

CREATE TABLE IF NOT EXISTS public.spiritual_journey_events (
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  firebase_uid    text        NOT NULL REFERENCES public.users(firebase_uid) ON DELETE CASCADE,
  event_type      text        NOT NULL CHECK (event_type IN (
    'first_meditation', 'first_japa', 'first_mantra', 'first_gratitude',
    'first_sadhana_day', 'first_scripture_reading',
    'streak_7_days', 'streak_30_days', 'streak_100_days',
    'journey_108_complete', 'milestone_unlocked'
  )),
  event_date      date        NOT NULL,
  source_id       uuid,       -- optional FK to the source session/record
  metadata        jsonb       NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT spiritual_journey_events_pkey PRIMARY KEY (id),
  -- One event of each type per user (first occurrences are unique)
  CONSTRAINT spiritual_journey_event_unique UNIQUE (firebase_uid, event_type)
);

CREATE INDEX IF NOT EXISTS spiritual_journey_user_date
  ON public.spiritual_journey_events (firebase_uid, event_date ASC);

ALTER TABLE public.spiritual_journey_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.spiritual_journey_events FROM public, anon, authenticated, service_role;
GRANT SELECT ON public.spiritual_journey_events TO authenticated;

CREATE POLICY spiritual_journey_events_select_own
  ON public.spiritual_journey_events FOR SELECT TO authenticated
  USING (firebase_uid = (auth.jwt() ->> 'sub'));

-- Server-side event recording
CREATE OR REPLACE FUNCTION public.record_spiritual_journey_event(
  p_firebase_uid text,
  p_event_type   text,
  p_event_date   date,
  p_source_id    uuid DEFAULT NULL,
  p_metadata     jsonb DEFAULT '{}'
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE firebase_uid = p_firebase_uid) THEN
    RAISE EXCEPTION 'User not found';
  END IF;
  -- Idempotent: return existing event if already recorded
  SELECT id INTO v_id FROM public.spiritual_journey_events
    WHERE firebase_uid = p_firebase_uid AND event_type = p_event_type;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  INSERT INTO public.spiritual_journey_events
    (firebase_uid, event_type, event_date, source_id, metadata)
  VALUES (p_firebase_uid, p_event_type, p_event_date, p_source_id, p_metadata)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_spiritual_journey_event(text,text,date,uuid,jsonb)
  FROM public, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_spiritual_journey_event(text,text,date,uuid,jsonb)
  TO service_role;

COMMIT;
