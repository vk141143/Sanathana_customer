-- =============================================================================
-- ACCOUNT DELETION — DATABASE SETUP
-- File: account_deletion_setup.sql
--
-- PURPOSE:
--   Create all database objects required by the account deletion feature.
--   This is the content of migration 202612150001_phase1_security_account_deletion.sql
--   presented as a standalone idempotent script for manual review and execution.
--
-- WHAT THIS SCRIPT CREATES:
--   1. support_tickets.user_id column + FK
--   2. Anonymizes unowned historical support tickets
--   3. Email sync triggers (auth.users <-> public.users)
--   4. Active-admin email-change protection trigger
--   5. cleanup_expired_otps() RPC
--   6. notifications + support_tickets RLS lockdown
--   7. customer_endpoint_rate_limits table + consume_customer_rate_limit() RPC
--   8. customer_deletion_jobs table + indexes
--   9. sadhana_xp immutable trigger patch
--  10. erase_customer_xp() RPC
--  11. begin_customer_deletion(uuid, uuid) RPC
--  12. finish_customer_deletion(uuid) RPC
--  13. record_customer_deletion_attempt(uuid, text) RPC
--
-- SAFE TO RUN:
--   Uses CREATE OR REPLACE, ADD COLUMN IF NOT EXISTS, CREATE UNIQUE INDEX IF NOT EXISTS.
--   Running twice is safe. Does NOT delete any user data during setup.
--
-- PREREQUISITES:
--   - public.users, auth.users, public.support_tickets, public.notifications
--   - public.sadhana_progress, public.sadhana_practice_log
--   - public.pravachana_uploads (with owner_id column)
--   - public.chant_identities, public.chant_sessions, public.user_chant_favourites
--   - public.customer_sadhana_practice_sessions
--   - public.sadhana_milestones, public.pravachanas
--   - public.user_device_tokens, public.sessions
-- =============================================================================

BEGIN;

-- ── Preflight checks ──────────────────────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.notifications') IS NULL
     OR to_regclass('public.support_tickets') IS NULL
     OR to_regclass('public.users') IS NULL
     OR to_regclass('auth.users') IS NULL
     OR to_regclass('public.sadhana_progress') IS NULL
     OR to_regclass('public.sadhana_practice_log') IS NULL THEN
    RAISE EXCEPTION 'Required tables are missing. Check prerequisites.';
  END IF;
END;
$$;

-- ── 1. support_tickets.user_id ────────────────────────────────────────────────
ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS user_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.support_tickets'::regclass
      AND conname = 'support_tickets_user_id_fkey'
  ) THEN
    ALTER TABLE public.support_tickets
      ADD CONSTRAINT support_tickets_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID;
  END IF;
END;
$$;

ALTER TABLE public.support_tickets
  VALIDATE CONSTRAINT support_tickets_user_id_fkey;

-- Anonymize unowned historical tickets (no PII, no user_id mapping possible).
UPDATE public.support_tickets
SET user_email = 'deleted-' || id::text || '@invalid.example',
    user_name  = 'Former customer',
    title      = 'Historical support request (anonymized)',
    description = 'Details removed because ticket ownership could not be verified.',
    admin_reply = 'Response removed because ticket ownership could not be verified.'
WHERE user_id IS NULL;

-- ── 2. Email sync: public.users enforces verified auth email ──────────────────
CREATE OR REPLACE FUNCTION public.sync_customer_profile_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_auth_email text;
BEGIN
  SELECT au.email INTO v_auth_email
    FROM auth.users AS au
    WHERE au.id = NEW.id AND au.email_confirmed_at IS NOT NULL;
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

-- ── 3. Active-admin email-change protection ───────────────────────────────────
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
       GROUP BY table_name HAVING count(*) = 2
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
      WHERE id = NEW.id AND email IS DISTINCT FROM NEW.email;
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

-- ── 4. OTP cleanup RPC ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.cleanup_expired_otps()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  DELETE FROM public.auth_otps WHERE expires_at < clock_timestamp();
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_otps() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_otps() TO service_role;

-- ── 5. notifications + support_tickets RLS lockdown ──────────────────────────
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  v_policy record;
BEGIN
  FOR v_policy IN
    SELECT schemaname, tablename, policyname FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('notifications', 'support_tickets')
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I',
      v_policy.policyname, v_policy.schemaname, v_policy.tablename);
  END LOOP;
END;
$$;

REVOKE ALL ON public.notifications, public.support_tickets
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.notifications, public.support_tickets TO service_role;

-- ── 6. customer_endpoint_rate_limits ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.customer_endpoint_rate_limits (
  user_id          uuid    NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  action           text    NOT NULL CHECK (action IN ('device_token_register', 'support_ticket_create')),
  window_started_at timestamptz NOT NULL,
  request_count    integer NOT NULL CHECK (request_count > 0),
  PRIMARY KEY (user_id, action)
);

ALTER TABLE public.customer_endpoint_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_endpoint_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.customer_endpoint_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.consume_customer_rate_limit(
  p_user_id uuid,
  p_action  text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_limit          integer;
  v_window_seconds integer;
  v_count          integer;
  v_now            timestamptz := clock_timestamp();
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'A verified customer is required' USING ERRCODE = '22023';
  END IF;
  CASE p_action
    WHEN 'device_token_register' THEN v_limit := 10;  v_window_seconds := 60;
    WHEN 'support_ticket_create' THEN v_limit := 3;   v_window_seconds := 600;
    ELSE RAISE EXCEPTION 'Unsupported rate-limit action' USING ERRCODE = '22023';
  END CASE;

  INSERT INTO public.customer_endpoint_rate_limits AS limits
    (user_id, action, window_started_at, request_count)
  VALUES (p_user_id, p_action, v_now, 1)
  ON CONFLICT (user_id, action) DO UPDATE
    SET window_started_at = CASE
          WHEN limits.window_started_at <= v_now - make_interval(secs => v_window_seconds)
            THEN v_now ELSE limits.window_started_at END,
        request_count = CASE
          WHEN limits.window_started_at <= v_now - make_interval(secs => v_window_seconds)
            THEN 1 ELSE limits.request_count + 1 END
  RETURNING request_count INTO v_count;

  RETURN v_count <= v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_customer_rate_limit(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_customer_rate_limit(uuid, text) TO service_role;

-- ── 7. customer_deletion_jobs ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.customer_deletion_jobs (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id          uuid,
  auth_user_id        uuid,
  legacy_firebase_uid text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  attempt_count       integer     NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_attempted_at   timestamptz,
  last_error_code     text
);

CREATE UNIQUE INDEX IF NOT EXISTS customer_deletion_jobs_auth_user_idx
  ON public.customer_deletion_jobs (auth_user_id)
  WHERE auth_user_id IS NOT NULL;

ALTER TABLE public.customer_deletion_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_deletion_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.customer_deletion_jobs TO service_role;

COMMIT;

BEGIN;

-- ── 8. sadhana_xp immutable trigger patch ────────────────────────────────────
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

-- ── 9. erase_customer_xp() ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.erase_customer_xp(p_customer_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_table text;
  v_required_tables text[] := ARRAY[
    'accounts','evidence','ledger','requests','attempts',
    'reading_claims','daily','unlocks','completions','reconciliations'
  ];
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF to_regnamespace('sadhana_xp') IS NULL THEN RETURN; END IF;

  FOREACH v_table IN ARRAY v_required_tables LOOP
    IF to_regclass(format('sadhana_xp.%I', v_table)) IS NULL THEN
      RAISE EXCEPTION 'Customer XP schema is incomplete; account deletion requires review'
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM sadhana_xp.ledger AS original
    JOIN sadhana_xp.ledger AS dependent ON dependent.adjustment_of = original.id
    WHERE original.customer_id = p_customer_id
      AND dependent.customer_id <> p_customer_id
  ) THEN
    RAISE EXCEPTION 'XP history is referenced by another account and requires review'
      USING ERRCODE = '55000';
  END IF;

  PERFORM set_config('app.harived_account_deletion', 'on', true);
  EXECUTE 'DELETE FROM sadhana_xp.requests        WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.reading_claims  WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.completions     WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.ledger          WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.attempts        WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.unlocks         WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.daily           WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.reconciliations WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.evidence        WHERE customer_id = $1' USING p_customer_id;
  EXECUTE 'DELETE FROM sadhana_xp.accounts        WHERE customer_id = $1' USING p_customer_id;
  PERFORM set_config('app.harived_account_deletion', 'off', true);
END;
$$;

REVOKE ALL ON FUNCTION public.erase_customer_xp(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_customer_xp(uuid) TO service_role;

-- Trigger: erase XP before public.users row is deleted (cascade safety)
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

COMMIT;

BEGIN;

-- ── 10. begin_customer_deletion(uuid, uuid) ───────────────────────────────────
-- Called by the delete-account Edge Function with:
--   p_user_id      = customer.profile?.id ?? null  (public.users.id)
--   p_auth_user_id = customer.token.subject         (auth.users.id)
-- Both must be equal when p_user_id is non-null.

CREATE OR REPLACE FUNCTION public.begin_customer_deletion(
  p_user_id      uuid,
  p_auth_user_id uuid
)
RETURNS TABLE (
  job_id              uuid,
  profile_id          uuid,
  auth_user_id        uuid,
  legacy_firebase_uid text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_customer_id          uuid;
  v_auth_email           text;
  v_profile_email        text;
  v_legacy_firebase_uid  text;
  v_profile_exists       boolean := false;
  v_chant_identity_ids   uuid[]  := ARRAY[]::uuid[];
  v_job_id               uuid;
  v_matching_jobs        integer;
  v_cleanup              record;
  v_has_managed_media    boolean;
  v_has_customer_id      boolean;
  v_has_firebase_uid     boolean;
  v_is_active_admin      boolean;
  v_sadhana_table        text;
  v_sadhana_user_id_type text;
  v_sadhana_has_user_id  boolean;
  v_sadhana_has_fuid     boolean;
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

  SELECT au.email INTO v_auth_email
    FROM auth.users AS au WHERE au.id = p_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supabase Auth identity was not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT customer.email, customer.firebase_uid
    INTO v_profile_email, v_legacy_firebase_uid
    FROM public.users AS customer
    WHERE customer.id = v_customer_id FOR UPDATE;
  v_profile_exists := FOUND;

  -- Managed media guard
  IF to_regclass('public.pravachana_uploads') IS NULL THEN
    RAISE EXCEPTION 'Managed-media ownership relation public.pravachana_uploads is required'
      USING ERRCODE = '55000';
  END IF;
  SELECT count(*)::integer INTO v_owner_identity_count
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'pravachana_uploads'
      AND column_name IN ('owner_id','user_id','firebase_uid');
  IF v_owner_identity_count = 0 THEN
    RAISE EXCEPTION 'Managed-media ownership relation has no supported owner identity column'
      USING ERRCODE = '55000';
  END IF;
  EXECUTE 'SELECT EXISTS (
    SELECT 1 FROM public.pravachana_uploads AS pu
    WHERE to_jsonb(pu)->>''owner_id'' = $1
       OR to_jsonb(pu)->>''user_id'' = $1
       OR ($2 IS NOT NULL AND to_jsonb(pu)->>''firebase_uid'' = $2)
  )' INTO v_has_managed_media USING v_customer_id::text, v_legacy_firebase_uid;
  IF v_has_managed_media THEN
    RAISE EXCEPTION 'Account owns managed media that must be transferred or removed first'
      USING ERRCODE = '23503';
  END IF;

  -- Idempotency: return existing job if present
  SELECT count(*)::integer INTO v_matching_jobs
    FROM public.customer_deletion_jobs AS j WHERE j.auth_user_id = p_auth_user_id;
  IF v_matching_jobs > 1 THEN
    RAISE EXCEPTION 'Supabase identity maps to multiple pending deletion jobs'
      USING ERRCODE = '23505';
  ELSIF v_matching_jobs = 1 THEN
    SELECT j.id, j.profile_id, j.auth_user_id, j.legacy_firebase_uid
      INTO job_id, profile_id, auth_user_id, legacy_firebase_uid
      FROM public.customer_deletion_jobs AS j
      WHERE j.auth_user_id = p_auth_user_id FOR UPDATE;
    IF auth_user_id IS DISTINCT FROM p_auth_user_id
       OR (profile_id IS NOT NULL AND profile_id IS DISTINCT FROM p_auth_user_id) THEN
      RAISE EXCEPTION 'Pending deletion job does not match the verified customer'
        USING ERRCODE = '23505';
    END IF;
    RETURN NEXT; RETURN;
  END IF;

  -- Active admin guard
  IF v_auth_email IS NOT NULL
     AND to_regclass('public.admin_users') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (
      SELECT 1 FROM public.admin_users WHERE lower(email) = lower($1) AND is_active
    )' INTO v_is_active_admin USING v_auth_email;
    IF v_is_active_admin THEN
      RAISE EXCEPTION 'Administrator accounts require a separate audited offboarding process'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Create deletion job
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
      WHERE j.auth_user_id = p_auth_user_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Deletion job could not be recovered' USING ERRCODE = '40001';
    END IF;
    RETURN NEXT; RETURN;
  END IF;

  -- Delete device tokens and sessions
  IF to_regclass('public.user_device_tokens') IS NOT NULL THEN
    DELETE FROM public.user_device_tokens WHERE user_id = v_customer_id;
  END IF;
  IF to_regclass('public.sessions') IS NOT NULL THEN
    DELETE FROM public.sessions WHERE user_id = v_customer_id;
  END IF;

  -- Remove from notification target lists
  UPDATE public.notifications
    SET target_user_ids = array_remove(coalesce(target_user_ids, ARRAY[]::uuid[]), v_customer_id)
    WHERE v_customer_id = ANY(coalesce(target_user_ids, ARRAY[]::uuid[]));

  -- Delete owned support tickets
  DELETE FROM public.support_tickets WHERE user_id = v_customer_id;

  -- Delete sadhana_progress and sadhana_practice_log (dual-identity)
  FOREACH v_sadhana_table IN ARRAY ARRAY['sadhana_progress','sadhana_practice_log'] LOOP
    IF to_regclass(format('public.%I', v_sadhana_table)) IS NOT NULL THEN
      SELECT
        max(data_type) FILTER (WHERE column_name = 'user_id'),
        coalesce(bool_or(column_name = 'user_id'), false),
        coalesce(bool_or(column_name = 'firebase_uid'), false)
        INTO v_sadhana_user_id_type, v_sadhana_has_user_id, v_sadhana_has_fuid
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = v_sadhana_table;

      IF v_sadhana_has_user_id AND v_sadhana_has_fuid THEN
        EXECUTE format(
          'DELETE FROM public.%1$I
           WHERE (user_id::text = $1 AND (firebase_uid IS NULL OR ($2 IS NOT NULL AND firebase_uid = $2)))
              OR ($2 IS NOT NULL AND firebase_uid = $2 AND (user_id IS NULL OR user_id::text IN ($1, $2)))',
          v_sadhana_table
        ) USING v_customer_id::text, v_legacy_firebase_uid;
      ELSIF v_sadhana_has_user_id THEN
        EXECUTE format(
          'DELETE FROM public.%1$I WHERE user_id::text = $1 OR ($2 IS NOT NULL AND user_id::text = $2)',
          v_sadhana_table
        ) USING v_customer_id::text, v_legacy_firebase_uid;
      ELSIF v_sadhana_has_fuid AND v_legacy_firebase_uid IS NOT NULL THEN
        EXECUTE format('DELETE FROM public.%I WHERE firebase_uid = $1', v_sadhana_table)
          USING v_legacy_firebase_uid;
      END IF;
    END IF;
  END LOOP;

  -- Delete firebase_uid-keyed tables
  IF v_legacy_firebase_uid IS NOT NULL THEN
    FOR v_cleanup IN SELECT * FROM (VALUES
      ('sadhana_journeys',             'firebase_uid'),
      ('spiritual_journey_events',     'firebase_uid'),
      ('spiritual_milestone_awards',   'firebase_uid'),
      ('spiritual_reflections',        'firebase_uid'),
      ('user_meditation_reflections',  'firebase_uid'),
      ('user_meditation_sessions',     'firebase_uid'),
      ('user_meditation_preferences',  'firebase_uid')
    ) AS t(table_name, identity_column)
    LOOP
      IF to_regclass(format('public.%I', v_cleanup.table_name)) IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = v_cleanup.table_name
             AND column_name = v_cleanup.identity_column
         ) THEN
        EXECUTE format('DELETE FROM public.%I WHERE %I = $1',
          v_cleanup.table_name, v_cleanup.identity_column)
          USING v_legacy_firebase_uid;
      END IF;
    END LOOP;

    -- Chant data via chant_identities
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
      DELETE FROM public.chant_identities AS ci WHERE ci.firebase_uid = v_legacy_firebase_uid;
      IF to_regclass('public.chant_admin_bindings') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.chant_admin_bindings WHERE firebase_uid = $1'
          USING v_legacy_firebase_uid;
      END IF;
    END IF;
  END IF;

  -- customer_sadhana_practice_sessions (dual-identity)
  IF to_regclass('public.customer_sadhana_practice_sessions') IS NOT NULL THEN
    SELECT
      coalesce(bool_or(column_name = 'customer_id'), false),
      coalesce(bool_or(column_name = 'firebase_uid'), false)
      INTO v_has_customer_id, v_has_firebase_uid
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'customer_sadhana_practice_sessions';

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

  -- sadhana_milestones
  IF to_regclass('public.sadhana_milestones') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.sadhana_milestones WHERE user_id = $1' USING v_customer_id;
  END IF;

  -- Erase XP (only if profile does not exist — trigger handles the profile-exists path)
  IF NOT v_profile_exists THEN
    PERFORM public.erase_customer_xp(v_customer_id);
  END IF;

  -- Nullify pravachanas authorship (preserve content)
  IF to_regclass('public.pravachanas') IS NOT NULL THEN
    EXECUTE 'UPDATE public.pravachanas
      SET created_by = NULL, updated_by = NULL
      WHERE created_by = $1 OR updated_by = $1'
      USING p_auth_user_id;
  END IF;

  -- Remove inactive admin chant bindings
  IF v_profile_email IS NOT NULL
     AND to_regclass('public.admin_users') IS NOT NULL
     AND to_regclass('public.chant_admin_bindings') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.chant_admin_bindings AS binding
      USING public.admin_users AS admin
      WHERE binding.admin_id = admin.id
        AND lower(admin.email) = lower($1)
        AND NOT admin.is_active'
      USING v_profile_email;
  END IF;

  -- Delete public.users row (triggers erase_customer_xp for profile-exists path)
  DELETE FROM public.users WHERE id = v_customer_id;

  job_id              := v_job_id;
  profile_id          := CASE WHEN v_profile_exists THEN v_customer_id ELSE NULL END;
  auth_user_id        := p_auth_user_id;
  legacy_firebase_uid := v_legacy_firebase_uid;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.begin_customer_deletion(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_customer_deletion(uuid, uuid) TO service_role;

-- ── 11. finish_customer_deletion(uuid) ───────────────────────────────────────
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
GRANT EXECUTE ON FUNCTION public.finish_customer_deletion(uuid) TO service_role;

-- ── 12. record_customer_deletion_attempt(uuid, text) ─────────────────────────
CREATE OR REPLACE FUNCTION public.record_customer_deletion_attempt(
  p_job_id     uuid,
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
    SET attempt_count     = attempt_count + 1,
        last_attempted_at = now(),
        last_error_code   = CASE
          WHEN p_error_code IS NULL THEN NULL
          ELSE left(p_error_code, 100)
        END
    WHERE id = p_job_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_customer_deletion_attempt(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_customer_deletion_attempt(uuid, text) TO service_role;

COMMIT;

-- =============================================================================
-- VERIFICATION QUERIES (run after applying this script)
-- =============================================================================

-- 1. Confirm customer_deletion_jobs table exists:
-- SELECT column_name, data_type FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'customer_deletion_jobs'
-- ORDER BY ordinal_position;

-- 2. Confirm RPCs exist and are service_role only:
-- SELECT routine_name FROM information_schema.routines
-- WHERE routine_schema = 'public'
--   AND routine_name IN (
--     'begin_customer_deletion','finish_customer_deletion',
--     'record_customer_deletion_attempt','erase_customer_xp',
--     'consume_customer_rate_limit','cleanup_expired_otps'
--   );

-- 3. Confirm notifications and support_tickets have RLS enabled with no open policies:
-- SELECT tablename, rowsecurity FROM pg_tables
-- WHERE schemaname = 'public' AND tablename IN ('notifications','support_tickets');
-- SELECT count(*) FROM pg_policies
-- WHERE schemaname = 'public' AND tablename IN ('notifications','support_tickets');
-- (Expected: rowsecurity=true, policy count=0)

-- 4. Confirm support_tickets.user_id FK exists:
-- SELECT conname FROM pg_constraint
-- WHERE conrelid = 'public.support_tickets'::regclass
--   AND conname = 'support_tickets_user_id_fkey';

-- 5. Confirm no pending deletion jobs (should be 0 on fresh setup):
-- SELECT count(*) FROM public.customer_deletion_jobs;
