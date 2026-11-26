-- ============================================================
-- SPIRITUAL GROWTH SYSTEM — CORRECTIVE MIGRATION
-- File: supabase/migrations/202612110001_spiritual_growth_corrections.sql
--
-- DO NOT EXECUTE AUTOMATICALLY. Review and apply manually in Supabase.
-- Safe to run AFTER 202612100001_spiritual_growth_system.sql.
-- All changes are additive or replace existing functions/triggers.
-- No tables, columns, or customer data are dropped.
--
-- Fixes addressed:
--   1. award_spiritual_milestone() — add per-milestone activity verification
--      against actual database records; never trust client-provided evidence.
--   2. sadhana_journeys INSERT guard — block completed status and non-zero
--      completed_days on insert; block completed_days manipulation on update.
--   3. complete_sadhana_journey() — verify 108 genuinely completed days from
--      sadhana_xp.daily before marking a journey complete.
--   4. spiritual_journey_events UNIQUE constraint — milestone_unlocked events
--      must be unique per (firebase_uid, event_type, source_id) not just type,
--      so multiple milestones can be recorded. Recreate with correct scope.
--   5. record_spiritual_journey_event() — add activity verification for
--      first-practice and streak events; prevent arbitrary client-driven events.
-- ============================================================

BEGIN;

-- ── 1. REPLACE award_spiritual_milestone() WITH VERIFIED VERSION ──────────────
--
-- The original function only checked user existence. This replacement
-- independently queries the actual database records for each milestone code
-- before awarding. Client-provided evidence_value is used only for display;
-- the real threshold check uses server-side counts.
--
-- Supported milestone codes and their verification sources:
--   first_sadhana_day      → sadhana_xp.daily (complete=true, ≥1 row)
--   sadhana_7_days         → sadhana_xp.daily (complete=true, ≥7 rows)
--   sadhana_30_days        → sadhana_xp.daily (complete=true, ≥30 rows)
--   japa_10000             → sadhana_xp.evidence (japa, sum(measured) ≥ 10000)
--   meditation_1000_min    → sadhana_xp.evidence (meditation, sum(measured)/60 ≥ 1000)
--   mantra_10_sessions     → sadhana_xp.completions (mantra, count ≥ 10)
--   gratitude_30_entries   → sadhana_xp.completions (gratitude, count ≥ 30)
--   scripture_first_chapter→ sadhana_xp.reading_claims (≥1 chapter claim)
--
-- Any unrecognised code raises an exception — no silent pass-through.
-- Idempotency: returns existing award id without re-checking if already awarded.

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
  v_customer_id uuid;
  v_id          uuid;
  v_verified    boolean := false;
  v_count       numeric;
BEGIN
  -- Resolve customer UUID from Firebase UID (text, never cast to uuid).
  SELECT id INTO v_customer_id FROM public.users WHERE firebase_uid = p_firebase_uid;
  IF v_customer_id IS NULL THEN
    RAISE EXCEPTION 'User not found for milestone award';
  END IF;

  -- Idempotent: return existing award without re-verifying.
  SELECT id INTO v_id FROM public.spiritual_milestone_awards
    WHERE firebase_uid = p_firebase_uid AND milestone_code = p_code;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  -- ── Per-milestone activity verification ──────────────────────────────────
  -- Each branch queries the authoritative server-side table.
  -- sadhana_xp schema tables are only accessible to service_role; this
  -- SECURITY DEFINER function runs as the function owner (service_role).

  IF p_code = 'first_sadhana_day' THEN
    -- Verify at least one genuinely completed Sadhana day.
    SELECT COUNT(*) INTO v_count
      FROM sadhana_xp.daily
      WHERE customer_id = v_customer_id AND complete = true;
    v_verified := v_count >= 1;

  ELSIF p_code = 'sadhana_7_days' THEN
    SELECT COUNT(*) INTO v_count
      FROM sadhana_xp.daily
      WHERE customer_id = v_customer_id AND complete = true;
    v_verified := v_count >= 7;

  ELSIF p_code = 'sadhana_30_days' THEN
    SELECT COUNT(*) INTO v_count
      FROM sadhana_xp.daily
      WHERE customer_id = v_customer_id AND complete = true;
    v_verified := v_count >= 30;

  ELSIF p_code = 'japa_10000' THEN
    -- Sum verified japa repetitions from the evidence table.
    -- evidence.measured is the verified repetition count per session.
    SELECT COALESCE(SUM(measured), 0) INTO v_count
      FROM sadhana_xp.evidence
      WHERE customer_id = v_customer_id AND category = 'japa';
    v_verified := v_count >= 10000;

  ELSIF p_code = 'meditation_1000_min' THEN
    -- evidence.measured for meditation is elapsed_duration_seconds.
    -- Convert to minutes: sum(measured) / 60 >= 1000 → sum >= 60000 seconds.
    SELECT COALESCE(SUM(measured), 0) INTO v_count
      FROM sadhana_xp.evidence
      WHERE customer_id = v_customer_id AND category = 'meditation';
    v_verified := v_count >= 60000; -- 1000 minutes in seconds

  ELSIF p_code = 'mantra_10_sessions' THEN
    -- Count verified mantra completions recorded by record_sadhana_completion.
    SELECT COUNT(*) INTO v_count
      FROM sadhana_xp.completions
      WHERE customer_id = v_customer_id AND category = 'mantra';
    v_verified := v_count >= 10;

  ELSIF p_code = 'gratitude_30_entries' THEN
    -- Count verified gratitude completions.
    SELECT COUNT(*) INTO v_count
      FROM sadhana_xp.completions
      WHERE customer_id = v_customer_id AND category = 'gratitude';
    v_verified := v_count >= 30;

  ELSIF p_code = 'scripture_first_chapter' THEN
    -- Verify at least one chapter reading claim exists.
    SELECT COUNT(*) INTO v_count
      FROM sadhana_xp.reading_claims
      WHERE customer_id = v_customer_id;
    v_verified := v_count >= 1;

  ELSE
    -- Reject any unrecognised milestone code. Never silently award.
    RAISE EXCEPTION 'Unrecognised milestone code: %', p_code;
  END IF;

  IF NOT v_verified THEN
    RAISE EXCEPTION 'Milestone % activity not yet verified for this customer', p_code;
  END IF;

  -- Insert the award. The UNIQUE constraint on (firebase_uid, milestone_code)
  -- provides a final race-condition guard.
  INSERT INTO public.spiritual_milestone_awards
    (firebase_uid, milestone_code, milestone_name, description, evidence_kind, evidence_value)
  VALUES
    (p_firebase_uid, p_code, p_name, p_description, p_evidence_kind, p_evidence_value)
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- Grants unchanged: service_role only.
REVOKE ALL ON FUNCTION public.award_spiritual_milestone(text,text,text,text,text,numeric)
  FROM public, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.award_spiritual_milestone(text,text,text,text,text,numeric)
  TO service_role;


-- ── 2. REPLACE guard_sadhana_journey() TO BLOCK INSERT ABUSE ─────────────────
--
-- The original trigger only blocked UPDATE-time completion. A customer could
-- INSERT a row with status='completed' or completed_days > 0 directly.
-- This replacement also validates INSERT rows.
--
-- Additional UPDATE protection: block direct changes to completed_days.

CREATE OR REPLACE FUNCTION public.guard_sadhana_journey()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Customers may only start an active journey with zero completed days.
    IF NEW.status <> 'active' THEN
      RAISE EXCEPTION 'New journeys must start with status=active';
    END IF;
    IF NEW.completed_days <> 0 THEN
      RAISE EXCEPTION 'New journeys must start with completed_days=0';
    END IF;
    IF NEW.completed_at IS NOT NULL THEN
      RAISE EXCEPTION 'New journeys cannot have a completion date';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Identity fields are immutable.
    IF NEW.firebase_uid IS DISTINCT FROM OLD.firebase_uid
      OR NEW.started_at IS DISTINCT FROM OLD.started_at
      OR NEW.total_days IS DISTINCT FROM OLD.total_days THEN
      RAISE EXCEPTION 'Journey identity cannot be changed';
    END IF;
    -- Customers cannot directly mark a journey completed.
    IF NEW.status = 'completed' AND OLD.status <> 'completed' THEN
      RAISE EXCEPTION 'Journey completion is recorded server-side only';
    END IF;
    -- Customers cannot manipulate completed_days directly.
    IF NEW.completed_days IS DISTINCT FROM OLD.completed_days THEN
      RAISE EXCEPTION 'Completed day count is maintained server-side only';
    END IF;
    -- Customers cannot set or change the completion timestamp.
    IF NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'Journey completion date is set server-side only';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Trigger already exists from the original migration; OR REPLACE on the
-- function is sufficient — the trigger continues to call the same function name.
REVOKE ALL ON FUNCTION public.guard_sadhana_journey() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_sadhana_journey() TO service_role;


-- ── 3. REPLACE complete_sadhana_journey() WITH VERIFIED COMPLETION ────────────
--
-- The original function accepted p_completed_days from the caller without
-- independently verifying it. This replacement counts genuinely completed days
-- from sadhana_xp.daily within the journey's date range and requires exactly
-- 108 before marking the journey complete.
--
-- Timezone handling: the journey's stored timezone is used to convert the
-- journey start date to a UTC range for the daily table lookup.
-- sadhana_xp.daily.local_date is already in the customer's timezone.

CREATE OR REPLACE FUNCTION public.complete_sadhana_journey(
  p_firebase_uid text,
  p_journey_id   uuid,
  p_completed_days integer  -- kept for API compatibility; value is ignored and re-derived
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog AS $$
DECLARE
  v_customer_id    uuid;
  v_journey        public.sadhana_journeys%ROWTYPE;
  v_verified_days  integer;
BEGIN
  SELECT id INTO v_customer_id FROM public.users WHERE firebase_uid = p_firebase_uid;
  IF v_customer_id IS NULL THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  -- Lock the journey row to prevent concurrent completion attempts.
  SELECT * INTO v_journey
    FROM public.sadhana_journeys
    WHERE id = p_journey_id
      AND firebase_uid = p_firebase_uid
      AND status = 'active'
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active journey not found for this user';
  END IF;

  -- Count genuinely completed days from the authoritative sadhana_xp.daily table.
  -- local_date is in the customer's timezone; started_at is a date in that timezone.
  -- We count complete days from journey start up to today in the customer's timezone.
  SELECT COUNT(*) INTO v_verified_days
    FROM sadhana_xp.daily
    WHERE customer_id = v_customer_id
      AND complete = true
      AND local_date >= v_journey.started_at
      AND local_date <= (now() AT TIME ZONE v_journey.timezone)::date;

  -- Require exactly 108 verified completed days. Missing days are not fabricated.
  IF v_verified_days < 108 THEN
    RAISE EXCEPTION
      'Journey completion requires 108 verified completed days; only % found',
      v_verified_days;
  END IF;

  UPDATE public.sadhana_journeys
    SET status        = 'completed',
        completed_at  = (now() AT TIME ZONE v_journey.timezone)::date,
        completed_days = v_verified_days,
        updated_at    = now()
    WHERE id = p_journey_id
      AND firebase_uid = p_firebase_uid
      AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Journey could not be completed (concurrent modification)';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_sadhana_journey(text, uuid, integer)
  FROM public, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.complete_sadhana_journey(text, uuid, integer)
  TO service_role;


-- ── 4. FIX spiritual_journey_events UNIQUE CONSTRAINT ────────────────────────
--
-- The original UNIQUE(firebase_uid, event_type) constraint prevents recording
-- more than one 'milestone_unlocked' event per user, even for different
-- milestones. The correct scope is:
--   - One event per (firebase_uid, event_type) for singleton events
--     (first_meditation, streak_7_days, journey_108_complete, etc.)
--   - Multiple 'milestone_unlocked' events per user, distinguished by source_id
--
-- Strategy: drop the existing constraint and replace with a partial unique index
-- for singleton event types, plus a separate partial unique index for
-- milestone_unlocked events keyed on (firebase_uid, event_type, source_id).
--
-- The original constraint name was 'spiritual_journey_event_unique'.

ALTER TABLE public.spiritual_journey_events
  DROP CONSTRAINT IF EXISTS spiritual_journey_event_unique;

-- Singleton events: one per user per type (all types except milestone_unlocked).
CREATE UNIQUE INDEX IF NOT EXISTS spiritual_journey_event_singleton
  ON public.spiritual_journey_events (firebase_uid, event_type)
  WHERE event_type <> 'milestone_unlocked';

-- Milestone events: one per user per milestone source (source_id = milestone award id).
-- source_id must be non-null for milestone_unlocked events.
CREATE UNIQUE INDEX IF NOT EXISTS spiritual_journey_event_milestone
  ON public.spiritual_journey_events (firebase_uid, source_id)
  WHERE event_type = 'milestone_unlocked' AND source_id IS NOT NULL;


-- ── 5. REPLACE record_spiritual_journey_event() WITH VERIFIED VERSION ─────────
--
-- The original function recorded any event without verifying the underlying
-- activity. This replacement:
--   - Verifies first-practice events against actual session/completion tables.
--   - Verifies streak events against sadhana_xp.daily.
--   - Verifies journey_108_complete against sadhana_journeys.
--   - Verifies milestone_unlocked against spiritual_milestone_awards.
--   - Rejects arbitrary event types not in the allowed list.
--   - Remains idempotent for singleton events.

CREATE OR REPLACE FUNCTION public.record_spiritual_journey_event(
  p_firebase_uid text,
  p_event_type   text,
  p_event_date   date,
  p_source_id    uuid DEFAULT NULL,
  p_metadata     jsonb DEFAULT '{}'
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog AS $$
DECLARE
  v_customer_id uuid;
  v_id          uuid;
  v_verified    boolean := false;
  v_count       integer;
BEGIN
  SELECT id INTO v_customer_id FROM public.users WHERE firebase_uid = p_firebase_uid;
  IF v_customer_id IS NULL THEN
    RAISE EXCEPTION 'User not found for journey event';
  END IF;

  -- Idempotent for singleton events: return existing record.
  IF p_event_type <> 'milestone_unlocked' THEN
    SELECT id INTO v_id FROM public.spiritual_journey_events
      WHERE firebase_uid = p_firebase_uid AND event_type = p_event_type;
    IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  ELSE
    -- For milestone_unlocked, idempotent on (firebase_uid, source_id).
    IF p_source_id IS NOT NULL THEN
      SELECT id INTO v_id FROM public.spiritual_journey_events
        WHERE firebase_uid = p_firebase_uid
          AND event_type = 'milestone_unlocked'
          AND source_id = p_source_id;
      IF v_id IS NOT NULL THEN RETURN v_id; END IF;
    END IF;
  END IF;

  -- ── Per-event-type activity verification ─────────────────────────────────

  IF p_event_type = 'first_meditation' THEN
    SELECT COUNT(*) INTO v_count
      FROM public.user_meditation_sessions
      WHERE firebase_uid = p_firebase_uid AND status = 'completed';
    v_verified := v_count >= 1;

  ELSIF p_event_type = 'first_japa' THEN
    -- Japa sessions are in chant_sessions linked via chant_identities.
    SELECT COUNT(*) INTO v_count
      FROM public.chant_sessions cs
      JOIN public.chant_identities ci ON ci.id = cs.user_id
      WHERE ci.firebase_uid = p_firebase_uid AND cs.status = 'completed';
    v_verified := v_count >= 1;

  ELSIF p_event_type = 'first_mantra' THEN
    SELECT COUNT(*) INTO v_count
      FROM public.customer_sadhana_practice_sessions
      WHERE firebase_uid = p_firebase_uid
        AND category = 'mantra'
        AND status = 'completed';
    v_verified := v_count >= 1;

  ELSIF p_event_type = 'first_gratitude' THEN
    SELECT COUNT(*) INTO v_count
      FROM public.customer_sadhana_practice_sessions
      WHERE firebase_uid = p_firebase_uid
        AND category = 'gratitude'
        AND status = 'completed';
    v_verified := v_count >= 1;

  ELSIF p_event_type = 'first_sadhana_day' THEN
    SELECT COUNT(*) INTO v_count
      FROM sadhana_xp.daily
      WHERE customer_id = v_customer_id AND complete = true;
    v_verified := v_count >= 1;

  ELSIF p_event_type = 'first_scripture_reading' THEN
    SELECT COUNT(*) INTO v_count
      FROM public.customer_sadhana_practice_sessions
      WHERE firebase_uid = p_firebase_uid
        AND category = 'scripture_reading'
        AND status = 'completed';
    v_verified := v_count >= 1;

  ELSIF p_event_type = 'streak_7_days' THEN
    -- Verify at least 7 completed days exist (not necessarily consecutive;
    -- the streak itself is computed by the progress function).
    SELECT COUNT(*) INTO v_count
      FROM sadhana_xp.daily
      WHERE customer_id = v_customer_id AND complete = true;
    v_verified := v_count >= 7;

  ELSIF p_event_type = 'streak_30_days' THEN
    SELECT COUNT(*) INTO v_count
      FROM sadhana_xp.daily
      WHERE customer_id = v_customer_id AND complete = true;
    v_verified := v_count >= 30;

  ELSIF p_event_type = 'streak_100_days' THEN
    SELECT COUNT(*) INTO v_count
      FROM sadhana_xp.daily
      WHERE customer_id = v_customer_id AND complete = true;
    v_verified := v_count >= 100;

  ELSIF p_event_type = 'journey_108_complete' THEN
    -- Verify a completed journey exists for this customer.
    SELECT COUNT(*) INTO v_count
      FROM public.sadhana_journeys
      WHERE firebase_uid = p_firebase_uid AND status = 'completed';
    v_verified := v_count >= 1;

  ELSIF p_event_type = 'milestone_unlocked' THEN
    -- Verify the referenced milestone award exists and belongs to this user.
    IF p_source_id IS NULL THEN
      RAISE EXCEPTION 'milestone_unlocked events require a source_id (milestone award id)';
    END IF;
    SELECT COUNT(*) INTO v_count
      FROM public.spiritual_milestone_awards
      WHERE id = p_source_id AND firebase_uid = p_firebase_uid;
    v_verified := v_count >= 1;

  ELSE
    RAISE EXCEPTION 'Unrecognised journey event type: %', p_event_type;
  END IF;

  IF NOT v_verified THEN
    RAISE EXCEPTION 'Activity not yet verified for journey event type: %', p_event_type;
  END IF;

  INSERT INTO public.spiritual_journey_events
    (firebase_uid, event_type, event_date, source_id, metadata)
  VALUES
    (p_firebase_uid, p_event_type, p_event_date, p_source_id, p_metadata)
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_spiritual_journey_event(text,text,date,uuid,jsonb)
  FROM public, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_spiritual_journey_event(text,text,date,uuid,jsonb)
  TO service_role;


-- ── 6. ADD MISSING INSERT POLICY GUARD FOR spiritual_reflections ──────────────
--
-- The original INSERT policy allows firebase_uid = auth.jwt() ->> 'sub'.
-- The trigger already blocks firebase_uid changes on UPDATE.
-- No additional policy change needed; the trigger covers ownership on INSERT too.
-- This comment documents the verified state.
--
-- Note on auth.jwt() ->> 'sub': Supabase with Firebase JWT integration exposes
-- the Firebase UID in the 'sub' claim of the JWT. The customerSupabase client
-- uses createFirebaseAccessToken which passes the Firebase ID token directly.
-- Supabase verifies this token and makes the claims available via auth.jwt().
-- This is the correct pattern for this application.


-- ── 7. VERIFY sadhana_journeys INSERT POLICY IS SUFFICIENT ───────────────────
--
-- The existing INSERT policy only checks firebase_uid = auth.jwt() ->> 'sub'.
-- The guard trigger (now updated above) enforces status='active' and
-- completed_days=0 on INSERT. Together these are sufficient.
-- No policy change needed.


COMMIT;
