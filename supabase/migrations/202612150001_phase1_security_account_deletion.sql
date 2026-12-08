BEGIN;

DO $$
DECLARE
  v_ticket_type text;
  v_user_id_type text;
  v_has_ticket_user_id boolean;
  v_has_existing_ticket_owner boolean;
  v_column record;
BEGIN
  IF to_regclass('public.notifications') IS NULL
     OR to_regclass('public.support_tickets') IS NULL
     OR to_regclass('public.users') IS NULL
     OR to_regclass('auth.users') IS NULL
     OR to_regclass('public.sadhana_progress') IS NULL
     OR to_regclass('public.sadhana_practice_log') IS NULL THEN
    RAISE EXCEPTION 'Phase 1 security migration requires Auth, customer, notification, support, and Sadhana tables';
  END IF;

  SELECT data_type INTO v_ticket_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'support_tickets' AND column_name = 'user_email';
  IF v_ticket_type IS NULL OR v_ticket_type NOT IN ('text', 'character varying') THEN
    RAISE EXCEPTION 'support_tickets.user_email must be text or varchar for anonymization';
  END IF;

  SELECT data_type INTO v_user_id_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'support_tickets' AND column_name = 'id';
  IF v_user_id_type IS NULL OR v_user_id_type <> 'uuid' THEN
    RAISE EXCEPTION 'support_tickets.id must be uuid for the supported API contract';
  END IF;

  FOR v_column IN
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'support_tickets'
      AND column_name IN ('title', 'description', 'status', 'admin_reply', 'user_name')
  LOOP
    IF v_column.data_type NOT IN ('text', 'character varying') THEN
      RAISE EXCEPTION 'support_tickets.% must be text or varchar for safe anonymization', v_column.column_name;
    END IF;
  END LOOP;

  IF (
    SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'support_tickets'
      AND column_name IN ('title', 'description', 'status', 'admin_reply', 'user_name')
  ) <> 5 THEN
    RAISE EXCEPTION 'support_tickets does not match the application ticket schema';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'support_tickets'
      AND column_name = 'user_id'
  ) INTO v_has_ticket_user_id;
  IF v_has_ticket_user_id THEN
    EXECUTE 'SELECT EXISTS (
      SELECT 1 FROM public.support_tickets WHERE user_id IS NOT NULL
    )' INTO v_has_existing_ticket_owner;
    IF v_has_existing_ticket_owner THEN
      RAISE EXCEPTION 'Existing support-ticket user_id ownership requires manual verification';
    END IF;
  END IF;

  FOR v_column IN
    SELECT table_name, column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('sadhana_progress', 'sadhana_practice_log')
      AND column_name IN ('user_id', 'firebase_uid')
  LOOP
    IF (v_column.column_name = 'user_id'
        AND v_column.data_type NOT IN ('text', 'character varying', 'uuid'))
       OR (v_column.column_name = 'firebase_uid'
        AND v_column.data_type NOT IN ('text', 'character varying')) THEN
      RAISE EXCEPTION 'Unsupported identity column type on public.%.%', v_column.table_name, v_column.column_name;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM (VALUES ('sadhana_progress'), ('sadhana_practice_log')) AS expected(table_name)
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.columns AS identity_column
      WHERE identity_column.table_schema = 'public'
        AND identity_column.table_name = expected.table_name
        AND identity_column.column_name IN ('user_id', 'firebase_uid')
    )
  ) THEN
    RAISE EXCEPTION 'Sadhana account tables must expose a supported owner identity column';
  END IF;
END;
$$;

ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS user_id uuid;

DO $$
DECLARE
  v_existing record;
BEGIN
  SELECT confrelid, confdeltype
    INTO v_existing
    FROM pg_constraint
    WHERE conrelid = 'public.support_tickets'::regclass
      AND conname = 'support_tickets_user_id_fkey';

  IF FOUND THEN
    IF v_existing.confrelid <> 'public.users'::regclass
       OR v_existing.confdeltype <> 'c' THEN
      RAISE EXCEPTION 'support_tickets_user_id_fkey exists with an incompatible target or delete action';
    END IF;
  ELSE
    ALTER TABLE public.support_tickets
      ADD CONSTRAINT support_tickets_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID;
  END IF;
END;
$$;

ALTER TABLE public.support_tickets
  VALIDATE CONSTRAINT support_tickets_user_id_fkey;

-- Unowned historical tickets cannot be assigned by matching email. Retain the
-- ticket ID, status, and timestamps, but remove identity and free-text content.
UPDATE public.support_tickets
SET user_email = 'deleted-' || id::text || '@invalid.example',
    user_name = 'Former customer',
    title = 'Historical support request (anonymized)',
    description = 'Details removed because ticket ownership could not be verified.',
    admin_reply = 'Response removed because ticket ownership could not be verified.'
WHERE user_id IS NULL;

CREATE OR REPLACE FUNCTION public.sync_customer_profile_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_auth_email text;
BEGIN
  SELECT au.email
    INTO v_auth_email
    FROM auth.users AS au
    WHERE au.id = NEW.id
      AND au.email_confirmed_at IS NOT NULL;

  IF FOUND THEN
    NEW.email := v_auth_email;
  ELSIF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'A verified Supabase Auth email is required for customer profile writes'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_sync_verified_auth_email ON public.users;
CREATE TRIGGER users_sync_verified_auth_email
  BEFORE INSERT OR UPDATE OF email ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.sync_customer_profile_email();

CREATE OR REPLACE FUNCTION public.prevent_active_admin_email_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_is_active_admin boolean;
BEGIN
  IF NEW.email IS DISTINCT FROM OLD.email
     AND OLD.email IS NOT NULL
     AND to_regclass('public.admin_users') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'admin_users'
         AND column_name IN ('email', 'is_active')
       GROUP BY table_name
       HAVING count(*) = 2
     ) THEN
    EXECUTE 'SELECT EXISTS (
      SELECT 1 FROM public.admin_users
      WHERE lower(email) = lower($1) AND is_active
    )' INTO v_is_active_admin USING OLD.email;
    IF v_is_active_admin THEN
      RAISE EXCEPTION 'Active administrator email changes require audited offboarding'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_auth_email_to_customer_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF NEW.email IS DISTINCT FROM OLD.email
     AND NEW.email_confirmed_at IS NOT NULL THEN
    UPDATE public.users
      SET email = NEW.email
      WHERE id = NEW.id
        AND email IS DISTINCT FROM NEW.email;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS auth_users_prevent_active_admin_email_change ON auth.users;
CREATE TRIGGER auth_users_prevent_active_admin_email_change
  BEFORE UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.prevent_active_admin_email_change();

DROP TRIGGER IF EXISTS auth_users_sync_customer_email ON auth.users;
CREATE TRIGGER auth_users_sync_customer_email
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.sync_auth_email_to_customer_profile();

-- This RPC is intended for a private scheduler (for example, pg_cron every
-- 15 minutes). Configure that scheduler only after reviewing the deployed
-- project; this migration deliberately does not install or schedule pg_cron.
-- Run the scheduled job as postgres after enabling pg_cron:
-- SELECT cron.schedule('cleanup-expired-auth-otps', '*/15 * * * *',
--   'SELECT public.cleanup_expired_otps()');
CREATE OR REPLACE FUNCTION public.cleanup_expired_otps()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  -- Execution is restricted to service_role; the owning postgres role can
  -- also invoke this from the explicitly configured scheduler.
  DELETE FROM public.auth_otps
    WHERE expires_at < clock_timestamp();
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_otps()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_otps()
  TO service_role;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  v_policy record;
  v_table text;
  v_columns text;
BEGIN
  FOR v_policy IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('notifications', 'support_tickets')
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I',
      v_policy.policyname, v_policy.schemaname, v_policy.tablename);
  END LOOP;

  FOREACH v_table IN ARRAY ARRAY['notifications', 'support_tickets'] LOOP
    SELECT string_agg(format('%I', attname), ', ')
      INTO v_columns
      FROM pg_attribute
      WHERE attrelid = format('public.%I', v_table)::regclass
        AND attnum > 0
        AND NOT attisdropped;

    IF v_columns IS NOT NULL THEN
      EXECUTE format(
        'REVOKE SELECT (%1$s), INSERT (%1$s), UPDATE (%1$s), REFERENCES (%1$s)
           ON TABLE public.%2$I FROM PUBLIC, anon, authenticated',
        v_columns,
        v_table
      );
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON public.notifications, public.support_tickets
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.notifications, public.support_tickets TO service_role;

CREATE TABLE public.customer_endpoint_rate_limits (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('device_token_register', 'support_ticket_create')),
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  PRIMARY KEY (user_id, action)
);

ALTER TABLE public.customer_endpoint_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_endpoint_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.customer_endpoint_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.consume_customer_rate_limit(
  p_user_id uuid,
  p_action text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_limit integer;
  v_window_seconds integer;
  v_count integer;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'A verified customer is required' USING ERRCODE = '22023';
  END IF;

  CASE p_action
    WHEN 'device_token_register' THEN
      v_limit := 10;
      v_window_seconds := 60;
    WHEN 'support_ticket_create' THEN
      v_limit := 3;
      v_window_seconds := 600;
    ELSE
      RAISE EXCEPTION 'Unsupported rate-limit action' USING ERRCODE = '22023';
  END CASE;

  INSERT INTO public.customer_endpoint_rate_limits AS limits
    (user_id, action, window_started_at, request_count)
  VALUES (p_user_id, p_action, v_now, 1)
  ON CONFLICT (user_id, action) DO UPDATE
    SET window_started_at = CASE
          WHEN limits.window_started_at <= v_now - make_interval(secs => v_window_seconds)
            THEN v_now
          ELSE limits.window_started_at
        END,
        request_count = CASE
          WHEN limits.window_started_at <= v_now - make_interval(secs => v_window_seconds)
            THEN 1
          ELSE limits.request_count + 1
        END
  RETURNING request_count INTO v_count;

  RETURN v_count <= v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_customer_rate_limit(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_customer_rate_limit(uuid, text)
  TO service_role;

CREATE TABLE public.customer_deletion_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid,
  auth_user_id uuid,
  legacy_firebase_uid text,
  created_at timestamptz NOT NULL DEFAULT now(),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_attempted_at timestamptz,
  last_error_code text
);

CREATE UNIQUE INDEX customer_deletion_jobs_auth_user_idx
  ON public.customer_deletion_jobs (auth_user_id)
  WHERE auth_user_id IS NOT NULL;

ALTER TABLE public.customer_deletion_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_deletion_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.customer_deletion_jobs TO service_role;

DO $$
BEGIN
  IF to_regnamespace('sadhana_xp') IS NOT NULL THEN
    EXECUTE $function$
      CREATE OR REPLACE FUNCTION sadhana_xp.immutable()
      RETURNS trigger
      LANGUAGE plpgsql
      SET search_path = pg_catalog
      AS $body$
      BEGIN
        IF TG_OP = 'DELETE'
           AND current_setting('app.harived_account_deletion', true) = 'on'
           AND auth.role() = 'service_role' THEN
          RETURN OLD;
        END IF;
        RAISE EXCEPTION 'XP audit records are append-only' USING ERRCODE = '55000';
      END
      $body$
    $function$;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.erase_customer_xp(p_customer_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_table text;
  v_required_tables text[] := ARRAY[
    'accounts', 'evidence', 'ledger', 'requests', 'attempts',
    'reading_claims', 'daily', 'unlocks', 'completions', 'reconciliations'
  ];
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF to_regnamespace('sadhana_xp') IS NULL THEN
    RETURN;
  END IF;

  FOREACH v_table IN ARRAY v_required_tables LOOP
    IF to_regclass(format('sadhana_xp.%I', v_table)) IS NULL THEN
      RAISE EXCEPTION 'Customer XP schema is incomplete; account deletion requires review'
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM sadhana_xp.ledger AS original
    JOIN sadhana_xp.ledger AS dependent
      ON dependent.adjustment_of = original.id
    WHERE original.customer_id = p_customer_id
      AND dependent.customer_id <> p_customer_id
  ) THEN
    RAISE EXCEPTION 'XP history is referenced by another account and requires review'
      USING ERRCODE = '55000';
  END IF;

  PERFORM set_config('app.harived_account_deletion', 'on', true);
  EXECUTE 'DELETE FROM sadhana_xp.requests WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.reading_claims WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.completions WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.ledger WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.attempts WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.unlocks WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.daily WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.reconciliations WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.evidence WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.accounts WHERE customer_id = $1' USING p_customer_id;
  PERFORM set_config('app.harived_account_deletion', 'off', true);
END;
$$;

REVOKE ALL ON FUNCTION public.erase_customer_xp(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_customer_xp(uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.erase_customer_xp_before_user_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  PERFORM public.erase_customer_xp(OLD.id);
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS users_erase_customer_xp_before_delete ON public.users;
CREATE TRIGGER users_erase_customer_xp_before_delete
  BEFORE DELETE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.erase_customer_xp_before_user_delete();

CREATE OR REPLACE FUNCTION public.begin_customer_deletion(
  p_user_id uuid,
  p_auth_user_id uuid,
  p_firebase_uid text,
  p_email text
)
RETURNS TABLE (
  job_id uuid,
  profile_id uuid,
  auth_user_id uuid,
  firebase_uid text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_chant_identity_ids uuid[];
  v_job_id uuid;
  v_cleanup record;
  v_has_xp_rows boolean;
  v_has_customer_id boolean;
  v_has_firebase_uid boolean;
  v_has_managed_media boolean;
  v_matching_jobs integer;
  v_owner_identity_count integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL AND p_auth_user_id IS NULL AND p_firebase_uid IS NULL THEN
    RAISE EXCEPTION 'A verified customer identity is required' USING ERRCODE = '22023';
  END IF;

  IF to_regclass('public.pravachana_uploads') IS NULL THEN
    RAISE EXCEPTION 'Managed-media ownership relation public.pravachana_uploads is required'
      USING ERRCODE = '55000';
  END IF;
  SELECT count(*)::integer
    INTO v_owner_identity_count
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'pravachana_uploads'
      AND column_name IN ('owner_id', 'user_id', 'firebase_uid');
  IF v_owner_identity_count = 0 THEN
    RAISE EXCEPTION 'Managed-media ownership relation has no supported owner identity column'
      USING ERRCODE = '55000';
  END IF;
  EXECUTE 'SELECT EXISTS (
    SELECT 1 FROM public.pravachana_uploads AS pu
    WHERE to_jsonb(pu)->>''owner_id'' = ANY($1)
       OR to_jsonb(pu)->>''user_id'' = ANY($1)
       OR ($2 IS NOT NULL AND to_jsonb(pu)->>''firebase_uid'' = $2)
  )'
  INTO v_has_managed_media
  USING array_remove(ARRAY[p_user_id::text, p_auth_user_id::text], NULL), p_firebase_uid;
  IF v_has_managed_media THEN
    RAISE EXCEPTION 'Account owns managed media that must be transferred or removed first'
      USING ERRCODE = '23503';
  END IF;

  SELECT count(*)::integer
    INTO v_matching_jobs
    FROM public.customer_deletion_jobs AS j
    WHERE (p_auth_user_id IS NOT NULL AND j.auth_user_id = p_auth_user_id)
       OR (p_firebase_uid IS NOT NULL AND j.firebase_uid = p_firebase_uid);
  IF v_matching_jobs > 1 THEN
    RAISE EXCEPTION 'Verified identity maps to multiple pending deletion jobs'
      USING ERRCODE = '23505';
  ELSIF v_matching_jobs = 1 THEN
    SELECT j.id, j.profile_id, j.auth_user_id, j.firebase_uid
      INTO job_id, profile_id, auth_user_id, firebase_uid
      FROM public.customer_deletion_jobs AS j
      WHERE (p_auth_user_id IS NOT NULL AND j.auth_user_id = p_auth_user_id)
         OR (p_firebase_uid IS NOT NULL AND j.firebase_uid = p_firebase_uid)
      LIMIT 1
      FOR UPDATE;
    RETURN NEXT;
    RETURN;
  END IF;

  IF p_user_id IS NOT NULL AND to_regnamespace('sadhana_xp') IS NOT NULL THEN
    FOR v_cleanup IN
      SELECT DISTINCT table_name
      FROM information_schema.columns
      WHERE table_schema = 'sadhana_xp'
        AND column_name = 'customer_id'
    LOOP
      EXECUTE format(
        'SELECT EXISTS (SELECT 1 FROM sadhana_xp.%I WHERE customer_id = $1)',
        v_cleanup.table_name
      )
      INTO v_has_xp_rows
      USING p_user_id;

      IF v_has_xp_rows THEN
        RAISE EXCEPTION 'Customer-owned Phase 2 records require an approved erasure procedure'
          USING ERRCODE = '55000';
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.customer_deletion_jobs (profile_id, auth_user_id, firebase_uid)
    VALUES (p_user_id, p_auth_user_id, p_firebase_uid)
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_job_id;

  IF v_job_id IS NULL THEN
    SELECT count(*)::integer
      INTO v_matching_jobs
      FROM public.customer_deletion_jobs AS j
      WHERE (p_auth_user_id IS NOT NULL AND j.auth_user_id = p_auth_user_id)
         OR (p_firebase_uid IS NOT NULL AND j.firebase_uid = p_firebase_uid);
    IF v_matching_jobs > 1 THEN
      RAISE EXCEPTION 'Verified identity maps to multiple pending deletion jobs'
        USING ERRCODE = '23505';
    ELSIF v_matching_jobs = 0 THEN
      RAISE EXCEPTION 'Deletion job could not be recovered' USING ERRCODE = '40001';
    END IF;

    SELECT j.id, j.profile_id, j.auth_user_id, j.firebase_uid
      INTO job_id, profile_id, auth_user_id, firebase_uid
      FROM public.customer_deletion_jobs AS j
      WHERE (p_auth_user_id IS NOT NULL AND j.auth_user_id = p_auth_user_id)
         OR (p_firebase_uid IS NOT NULL AND j.firebase_uid = p_firebase_uid)
      LIMIT 1
      FOR UPDATE;
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT coalesce(array_agg(ci.id), ARRAY[]::uuid[])
    INTO v_chant_identity_ids
    FROM public.chant_identities AS ci
    WHERE p_firebase_uid IS NOT NULL AND ci.firebase_uid = p_firebase_uid;

  IF p_user_id IS NOT NULL THEN
    DELETE FROM public.user_device_tokens WHERE user_id = p_user_id;
    DELETE FROM public.sessions WHERE user_id = p_user_id;
  END IF;

  IF p_user_id IS NOT NULL THEN
    UPDATE public.notifications
      SET target_user_ids = array_remove(coalesce(target_user_ids, ARRAY[]::uuid[]), p_user_id)
      WHERE p_user_id = ANY(coalesce(target_user_ids, ARRAY[]::uuid[]));
  END IF;
  IF p_auth_user_id IS NOT NULL AND p_auth_user_id IS DISTINCT FROM p_user_id THEN
    UPDATE public.notifications
      SET target_user_ids = array_remove(coalesce(target_user_ids, ARRAY[]::uuid[]), p_auth_user_id)
      WHERE p_auth_user_id = ANY(coalesce(target_user_ids, ARRAY[]::uuid[]));
  END IF;

  IF p_firebase_uid IS NOT NULL THEN
    FOR v_cleanup IN
      SELECT * FROM (VALUES
        ('sadhana_practice_log', 'user_id'),
        ('sadhana_progress', 'user_id'),
        ('customer_streak_milestones', 'firebase_uid'),
        ('sadhana_journeys', 'firebase_uid'),
        ('spiritual_journey_events', 'firebase_uid'),
        ('spiritual_milestone_awards', 'firebase_uid'),
        ('spiritual_reflections', 'firebase_uid'),
        ('user_meditation_reflections', 'firebase_uid'),
        ('user_meditation_sessions', 'firebase_uid'),
        ('user_meditation_preferences', 'firebase_uid')
      ) AS cleanup(table_name, identity_column)
    LOOP
      IF to_regclass(format('public.%I', v_cleanup.table_name)) IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = v_cleanup.table_name
            AND column_name = v_cleanup.identity_column
        )
      THEN
        EXECUTE format(
          'DELETE FROM public.%I WHERE %I = $1',
          v_cleanup.table_name,
          v_cleanup.identity_column
        )
        USING p_firebase_uid;
      END IF;
    END LOOP;

    DELETE FROM public.chant_sessions
      WHERE user_id = ANY(v_chant_identity_ids);
    DELETE FROM public.user_chant_favourites
      WHERE user_id = ANY(v_chant_identity_ids);
    DELETE FROM public.chant_daily_stats
      WHERE user_id = ANY(v_chant_identity_ids);
    DELETE FROM public.chant_identities AS ci WHERE ci.firebase_uid = p_firebase_uid;
    DELETE FROM public.chant_admin_bindings AS cab WHERE cab.firebase_uid = p_firebase_uid;
  END IF;

  IF p_user_id IS NOT NULL OR p_firebase_uid IS NOT NULL THEN
    IF to_regclass('public.customer_sadhana_practice_sessions') IS NOT NULL THEN
      SELECT
        coalesce(bool_or(column_name = 'customer_id'), false),
        coalesce(bool_or(column_name = 'firebase_uid'), false)
        INTO v_has_customer_id, v_has_firebase_uid
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'customer_sadhana_practice_sessions';

      IF v_has_customer_id AND v_has_firebase_uid THEN
        EXECUTE 'DELETE FROM public.customer_sadhana_practice_sessions
          WHERE ($1 IS NOT NULL AND customer_id = $1)
             OR ($2 IS NOT NULL AND firebase_uid = $2)'
          USING p_user_id, p_firebase_uid;
      ELSIF v_has_customer_id THEN
        EXECUTE 'DELETE FROM public.customer_sadhana_practice_sessions
          WHERE customer_id = $1'
          USING p_user_id;
      ELSIF v_has_firebase_uid AND p_firebase_uid IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.customer_sadhana_practice_sessions
          WHERE firebase_uid = $1'
          USING p_firebase_uid;
      END IF;
    END IF;
  END IF;

  IF p_auth_user_id IS NOT NULL THEN
    DELETE FROM public.sadhana_milestones WHERE user_id = p_auth_user_id;
    UPDATE public.pravachanas
      SET created_by = NULL, updated_by = NULL
      WHERE created_by = p_auth_user_id OR updated_by = p_auth_user_id;
  END IF;

  IF p_user_id IS NOT NULL THEN
    DELETE FROM public.chant_daily_stats WHERE user_id = p_user_id;
    DELETE FROM public.users WHERE id = p_user_id;
  END IF;
  IF p_firebase_uid IS NOT NULL THEN
    DELETE FROM public.users AS u WHERE u.firebase_uid = p_firebase_uid;
  END IF;

  job_id := v_job_id;
  profile_id := p_user_id;
  auth_user_id := p_auth_user_id;
  firebase_uid := p_firebase_uid;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.begin_customer_deletion(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_customer_deletion(uuid, uuid, text, text)
  TO service_role;

-- Replace the legacy dual-provider signature before this migration commits.
DROP FUNCTION public.begin_customer_deletion(uuid, uuid, text, text);

CREATE FUNCTION public.begin_customer_deletion(
  p_user_id uuid,
  p_auth_user_id uuid
)
RETURNS TABLE (
  job_id uuid,
  profile_id uuid,
  auth_user_id uuid,
  legacy_firebase_uid text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_customer_id uuid;
  v_auth_email text;
  v_profile_email text;
  v_legacy_firebase_uid text;
  v_profile_exists boolean := false;
  v_chant_identity_ids uuid[] := ARRAY[]::uuid[];
  v_job_id uuid;
  v_matching_jobs integer;
  v_cleanup record;
  v_has_managed_media boolean;
  v_has_customer_id boolean;
  v_has_firebase_uid boolean;
  v_is_active_admin boolean;
  v_sadhana_table text;
  v_sadhana_user_id_type text;
  v_sadhana_has_user_id boolean;
  v_sadhana_has_firebase_uid boolean;
  v_owner_identity_count integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_auth_user_id IS NULL
     OR (p_user_id IS NOT NULL AND p_user_id <> p_auth_user_id) THEN
    RAISE EXCEPTION 'A verified Supabase Auth identity is required'
      USING ERRCODE = '22023';
  END IF;
  v_customer_id := p_auth_user_id;

  SELECT au.email
    INTO v_auth_email
    FROM auth.users AS au
    WHERE au.id = p_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supabase Auth identity was not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT customer.email, customer.firebase_uid
    INTO v_profile_email, v_legacy_firebase_uid
    FROM public.users AS customer
    WHERE customer.id = v_customer_id
    FOR UPDATE;
  v_profile_exists := FOUND;

  IF to_regclass('public.pravachana_uploads') IS NULL THEN
    RAISE EXCEPTION 'Managed-media ownership relation public.pravachana_uploads is required'
      USING ERRCODE = '55000';
  END IF;
  SELECT count(*)::integer
    INTO v_owner_identity_count
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'pravachana_uploads'
      AND column_name IN ('owner_id', 'user_id', 'firebase_uid');
  IF v_owner_identity_count = 0 THEN
    RAISE EXCEPTION 'Managed-media ownership relation has no supported owner identity column'
      USING ERRCODE = '55000';
  END IF;
  EXECUTE 'SELECT EXISTS (
    SELECT 1 FROM public.pravachana_uploads AS pu
    WHERE to_jsonb(pu)->>''owner_id'' = $1
       OR to_jsonb(pu)->>''user_id'' = $1
       OR ($2 IS NOT NULL AND to_jsonb(pu)->>''firebase_uid'' = $2)
  )'
    INTO v_has_managed_media
    USING v_customer_id::text, v_legacy_firebase_uid;
  IF v_has_managed_media THEN
    RAISE EXCEPTION 'Account owns managed media that must be transferred or removed first'
      USING ERRCODE = '23503';
  END IF;

  SELECT count(*)::integer
    INTO v_matching_jobs
    FROM public.customer_deletion_jobs AS j
    WHERE j.auth_user_id = p_auth_user_id;
  IF v_matching_jobs > 1 THEN
    RAISE EXCEPTION 'Supabase identity maps to multiple pending deletion jobs'
      USING ERRCODE = '23505';
  ELSIF v_matching_jobs = 1 THEN
    SELECT j.id, j.profile_id, j.auth_user_id, j.legacy_firebase_uid
      INTO job_id, profile_id, auth_user_id, legacy_firebase_uid
      FROM public.customer_deletion_jobs AS j
      WHERE j.auth_user_id = p_auth_user_id
      FOR UPDATE;
    IF auth_user_id IS DISTINCT FROM p_auth_user_id
       OR (profile_id IS NOT NULL AND profile_id IS DISTINCT FROM p_auth_user_id) THEN
      RAISE EXCEPTION 'Pending deletion job does not match the verified customer'
        USING ERRCODE = '23505';
    END IF;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_auth_email IS NOT NULL
     AND to_regclass('public.admin_users') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'admin_users'
         AND column_name = 'email'
     )
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'admin_users'
         AND column_name = 'is_active'
     ) THEN
    EXECUTE 'SELECT EXISTS (
      SELECT 1 FROM public.admin_users
      WHERE lower(email) = lower($1) AND is_active
    )' INTO v_is_active_admin USING v_auth_email;
    IF v_is_active_admin THEN
      RAISE EXCEPTION 'Administrator accounts require a separate audited offboarding process'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  INSERT INTO public.customer_deletion_jobs (profile_id, auth_user_id, legacy_firebase_uid)
    VALUES (
      CASE WHEN v_profile_exists THEN v_customer_id ELSE NULL END,
      p_auth_user_id,
      v_legacy_firebase_uid
    )
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_job_id;

  IF v_job_id IS NULL THEN
    SELECT j.id, j.profile_id, j.auth_user_id, j.legacy_firebase_uid
      INTO job_id, profile_id, auth_user_id, legacy_firebase_uid
      FROM public.customer_deletion_jobs AS j
      WHERE j.auth_user_id = p_auth_user_id
      FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Deletion job could not be recovered' USING ERRCODE = '40001';
    END IF;
    IF auth_user_id IS DISTINCT FROM p_auth_user_id
       OR (profile_id IS NOT NULL AND profile_id IS DISTINCT FROM p_auth_user_id) THEN
      RAISE EXCEPTION 'Pending deletion job does not match the verified customer'
        USING ERRCODE = '23505';
    END IF;
    RETURN NEXT;
    RETURN;
  END IF;

  IF to_regclass('public.user_device_tokens') IS NOT NULL THEN
    DELETE FROM public.user_device_tokens WHERE user_id = v_customer_id;
  END IF;
  IF to_regclass('public.sessions') IS NOT NULL THEN
    DELETE FROM public.sessions WHERE user_id = v_customer_id;
  END IF;

  UPDATE public.notifications
    SET target_user_ids = array_remove(coalesce(target_user_ids, ARRAY[]::uuid[]), v_customer_id)
    WHERE v_customer_id = ANY(coalesce(target_user_ids, ARRAY[]::uuid[]));

  DELETE FROM public.support_tickets WHERE user_id = v_customer_id;

  FOREACH v_sadhana_table IN ARRAY ARRAY['sadhana_progress', 'sadhana_practice_log'] LOOP
    IF to_regclass(format('public.%I', v_sadhana_table)) IS NOT NULL THEN
      SELECT
        max(data_type) FILTER (WHERE column_name = 'user_id'),
        coalesce(bool_or(column_name = 'user_id'), false),
        coalesce(bool_or(column_name = 'firebase_uid'), false)
        INTO v_sadhana_user_id_type, v_sadhana_has_user_id, v_sadhana_has_firebase_uid
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = v_sadhana_table;

      IF v_sadhana_has_user_id
         AND v_sadhana_user_id_type NOT IN ('text', 'character varying', 'uuid') THEN
        RAISE EXCEPTION 'Unsupported Sadhana owner identity type on public.%', v_sadhana_table
          USING ERRCODE = '55000';
      END IF;

      IF v_sadhana_has_user_id AND v_sadhana_has_firebase_uid THEN
        EXECUTE format(
          'DELETE FROM public.%1$I
           WHERE (
             user_id::text = $1
             AND (firebase_uid IS NULL OR ($2 IS NOT NULL AND firebase_uid = $2))
           )
           OR (
             $2 IS NOT NULL
             AND firebase_uid = $2
             AND (user_id IS NULL OR user_id::text IN ($1, $2))
           )',
          v_sadhana_table
        ) USING v_customer_id::text, v_legacy_firebase_uid;
      ELSIF v_sadhana_has_user_id THEN
        EXECUTE format(
          'DELETE FROM public.%1$I
           WHERE user_id::text = $1 OR ($2 IS NOT NULL AND user_id::text = $2)',
          v_sadhana_table
        ) USING v_customer_id::text, v_legacy_firebase_uid;
      ELSIF v_sadhana_has_firebase_uid AND v_legacy_firebase_uid IS NOT NULL THEN
        EXECUTE format('DELETE FROM public.%I WHERE firebase_uid = $1', v_sadhana_table)
          USING v_legacy_firebase_uid;
      ELSE
        RAISE EXCEPTION 'Sadhana table has no verified owner identity: public.%', v_sadhana_table
          USING ERRCODE = '55000';
      END IF;
    END IF;
  END LOOP;

  IF v_legacy_firebase_uid IS NOT NULL THEN
    FOR v_cleanup IN
      SELECT * FROM (VALUES
        ('sadhana_journeys', 'firebase_uid'),
        ('spiritual_journey_events', 'firebase_uid'),
        ('spiritual_milestone_awards', 'firebase_uid'),
        ('spiritual_reflections', 'firebase_uid'),
        ('user_meditation_reflections', 'firebase_uid'),
        ('user_meditation_sessions', 'firebase_uid'),
        ('user_meditation_preferences', 'firebase_uid')
      ) AS cleanup(table_name, identity_column)
    LOOP
      IF EXISTS (
        SELECT 1 FROM pg_class
        WHERE oid = to_regclass(format('public.%I', v_cleanup.table_name))
          AND relkind IN ('r', 'p')
      ) AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = v_cleanup.table_name
          AND column_name = v_cleanup.identity_column
      ) THEN
        EXECUTE format(
          'DELETE FROM public.%I WHERE %I = $1',
          v_cleanup.table_name,
          v_cleanup.identity_column
        ) USING v_legacy_firebase_uid;
      END IF;
    END LOOP;

    IF to_regclass('public.chant_identities') IS NOT NULL THEN
      SELECT coalesce(array_agg(ci.id), ARRAY[]::uuid[])
        INTO v_chant_identity_ids
        FROM public.chant_identities AS ci
        WHERE ci.firebase_uid = v_legacy_firebase_uid;

      IF to_regclass('public.chant_sessions') IS NOT NULL THEN
        DELETE FROM public.chant_sessions WHERE user_id = ANY(v_chant_identity_ids);
      END IF;
      IF to_regclass('public.user_chant_favourites') IS NOT NULL THEN
        DELETE FROM public.user_chant_favourites WHERE user_id = ANY(v_chant_identity_ids);
      END IF;
      DELETE FROM public.chant_identities AS ci
        WHERE ci.firebase_uid = v_legacy_firebase_uid;
      IF to_regclass('public.chant_admin_bindings') IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'chant_admin_bindings'
             AND column_name = 'firebase_uid'
         ) THEN
        EXECUTE 'DELETE FROM public.chant_admin_bindings WHERE firebase_uid = $1'
          USING v_legacy_firebase_uid;
      END IF;
    END IF;
  END IF;

  IF to_regclass('public.customer_sadhana_practice_sessions') IS NOT NULL THEN
    SELECT
      coalesce(bool_or(column_name = 'customer_id'), false),
      coalesce(bool_or(column_name = 'firebase_uid'), false)
      INTO v_has_customer_id, v_has_firebase_uid
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'customer_sadhana_practice_sessions';

    IF v_has_customer_id AND v_has_firebase_uid THEN
      EXECUTE 'DELETE FROM public.customer_sadhana_practice_sessions
        WHERE customer_id = $1 OR ($2 IS NOT NULL AND firebase_uid = $2)'
        USING v_customer_id, v_legacy_firebase_uid;
    ELSIF v_has_customer_id THEN
      EXECUTE 'DELETE FROM public.customer_sadhana_practice_sessions WHERE customer_id = $1'
        USING v_customer_id;
    ELSIF v_has_firebase_uid AND v_legacy_firebase_uid IS NOT NULL THEN
      EXECUTE 'DELETE FROM public.customer_sadhana_practice_sessions WHERE firebase_uid = $1'
        USING v_legacy_firebase_uid;
    END IF;
  END IF;

  IF to_regclass('public.sadhana_milestones') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'sadhana_milestones'
         AND column_name = 'user_id'
     ) THEN
    EXECUTE 'DELETE FROM public.sadhana_milestones WHERE user_id = $1'
      USING v_customer_id;
  END IF;

  IF NOT v_profile_exists THEN
    PERFORM public.erase_customer_xp(v_customer_id);
  END IF;

  IF to_regclass('public.pravachanas') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'pravachanas'
         AND column_name = 'created_by'
     )
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'pravachanas'
         AND column_name = 'updated_by'
     ) THEN
    EXECUTE 'UPDATE public.pravachanas
      SET created_by = NULL, updated_by = NULL
      WHERE created_by = $1 OR updated_by = $1'
      USING p_auth_user_id;
  END IF;

  IF v_profile_email IS NOT NULL
     AND to_regclass('public.admin_users') IS NOT NULL
     AND to_regclass('public.chant_admin_bindings') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'admin_users'
         AND column_name IN ('id', 'email', 'is_active')
       GROUP BY table_name
       HAVING count(*) = 3
     )
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'chant_admin_bindings'
         AND column_name = 'admin_id'
     ) THEN
    EXECUTE 'DELETE FROM public.chant_admin_bindings AS binding
      USING public.admin_users AS admin
      WHERE binding.admin_id = admin.id
        AND lower(admin.email) = lower($1)
        AND NOT admin.is_active'
      USING v_profile_email;
  END IF;

  DELETE FROM public.users WHERE id = v_customer_id;

  job_id := v_job_id;
  profile_id := CASE WHEN v_profile_exists THEN v_customer_id ELSE NULL END;
  auth_user_id := p_auth_user_id;
  legacy_firebase_uid := v_legacy_firebase_uid;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.begin_customer_deletion(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_customer_deletion(uuid, uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.finish_customer_deletion(p_job_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.customer_deletion_jobs WHERE id = p_job_id;
END;
$$;

REVOKE ALL ON FUNCTION public.finish_customer_deletion(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_customer_deletion(uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.record_customer_deletion_attempt(
  p_job_id uuid,
  p_error_code text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  UPDATE public.customer_deletion_jobs
    SET attempt_count = attempt_count + 1,
        last_attempted_at = now(),
        last_error_code = CASE
          WHEN p_error_code IS NULL THEN NULL
          ELSE left(p_error_code, 100)
        END
    WHERE id = p_job_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_customer_deletion_attempt(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_customer_deletion_attempt(uuid, text)
  TO service_role;

COMMIT;
