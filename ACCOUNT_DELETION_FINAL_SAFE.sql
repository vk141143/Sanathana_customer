-- =============================================================================
-- ACCOUNT DELETION — FINAL SAFE SETUP SCRIPT
-- File: ACCOUNT_DELETION_FINAL_SAFE.sql
--
-- ARCHITECTURE CONTEXT
-- ====================
-- Active auth:  Supabase Auth + Resend OTP only.
-- Identity:     public.users.id = auth.uid() (always a Supabase UUID).
-- Firebase:     firebase_uid is a legacy data column only.
--
-- VERIFIED SCHEMA FACTS (from dbschema.md)
-- =========================================
-- public.users: id uuid PK, firebase_uid text UNIQUE nullable
-- pravachana_uploads.owner_id: FK -> auth.users(id)  [NOT public.users]
--   The RPC checks this column by casting to text. Works correctly because
--   auth.users.id = public.users.id for all Supabase Auth customers.
-- sadhana_progress.user_id: FK -> auth.users(id) (uuid)
-- sadhana_progress.firebase_uid: FK -> public.users(firebase_uid) (text)
-- sadhana_practice_log.user_id: FK -> auth.users(id) (uuid, NOT NULL)
-- sadhana_practice_log.firebase_uid: FK -> public.users(firebase_uid) (text, nullable)
-- sadhana_milestones.user_id: FK -> auth.users(id) (uuid, NOT NULL)
-- sessions.user_id: FK -> public.users(id) ON DELETE CASCADE (implicit)
-- user_device_tokens.user_id: FK -> public.users(id) ON DELETE CASCADE
-- support_tickets: no user_id column in base schema (added by this script)
-- spiritual_milestone_awards.firebase_uid: FK -> public.users(firebase_uid)
--   migration 202612130001 adds customer_id uuid FK -> public.users(id)
-- spiritual_reflections.firebase_uid: FK -> public.users(firebase_uid)
-- sadhana_journeys.firebase_uid: FK -> public.users(firebase_uid)
-- spiritual_journey_events.firebase_uid: FK -> public.users(firebase_uid)
-- user_meditation_sessions.firebase_uid: FK -> public.users(firebase_uid)
-- user_meditation_reflections.firebase_uid: FK -> public.users(firebase_uid)
-- user_meditation_preferences.firebase_uid: FK -> public.users(firebase_uid)
-- chant_identities: no FK to public.users (standalone, keyed by firebase_uid text)
-- pravachanas.created_by / updated_by: FK -> auth.users(id) SET NULL on delete
--   (verified: constraint uses auth.users not public.users)
--
-- FOREIGN KEYS TO public.users(id) — CASCADE on DELETE:
--   customer_sadhana_practice_sessions.customer_id (after GRATITUDE script)
--   spiritual_milestone_awards.customer_id (after migration 202612130001)
--   sessions.user_id
--   user_device_tokens.user_id
--   customer_endpoint_rate_limits.user_id (created by this script)
--   support_tickets.user_id (created by this script)
--
-- FOREIGN KEYS TO public.users(firebase_uid) — CASCADE on DELETE:
--   sadhana_journeys.firebase_uid
--   spiritual_journey_events.firebase_uid
--   spiritual_milestone_awards.firebase_uid
--   spiritual_reflections.firebase_uid
--   user_meditation_reflections.firebase_uid
--   user_meditation_sessions.firebase_uid
--   user_meditation_preferences.firebase_uid
--   customer_sadhana_practice_sessions.firebase_uid (original FK)
--
-- FOREIGN KEYS TO auth.users(id) — not cascaded by public.users DELETE:
--   sadhana_progress.user_id (must be deleted explicitly in RPC)
--   sadhana_practice_log.user_id (must be deleted explicitly in RPC)
--   sadhana_milestones.user_id (must be deleted explicitly in RPC)
--   pravachana_uploads.owner_id (RESTRICT — blocks deletion if rows exist)
--   pravachanas.created_by / updated_by (SET NULL — handled by RPC UPDATE)
--   admin_users.auth_user_id (SET NULL implicitly — not a customer table)
--
-- CANNOT VERIFY FROM SOURCE FILES
-- =================================
-- 1. Whether sadhana_xp schema and its 10 tables exist in production.
--    erase_customer_xp() returns early if sadhana_xp schema is absent.
-- 2. Whether sadhana_xp.immutable() trigger currently exists and its body.
--    The DO $$ block only patches it if sadhana_xp schema exists.
-- 3. Whether chant_daily_stats table exists (referenced in actual migration
--    202612150001 but not in dbschema.md). The RPC checks existence at runtime.
-- 4. Exact RLS policies currently on notifications and support_tickets.
--    Run checklist item 2 before executing.
-- 5. Whether begin_customer_deletion(uuid,uuid,text,text) 4-arg version
--    currently exists. Run checklist item 4 before executing.
--
-- EDGE FUNCTION CALL SEQUENCE (verified from delete-account/index.ts)
-- ====================================================================
-- 1. bearerToken(request) — extract Supabase JWT
-- 2. verifyRequestCustomer(token, service) — service.auth.getUser(token)
--    Returns null if token invalid. Checks hasRecentAuthentication (600s).
-- 3. Verifies customer.profile.id === customer.token.subject if profile exists
-- 4. service.rpc('begin_customer_deletion', {
--      p_user_id: customer.profile?.id ?? null,
--      p_auth_user_id: customer.token.subject })
--    On error code '23503': returns HTTP 409 (managed media)
--    On other error: returns HTTP 503 (no identity removed)
-- 5. Verifies job.auth_user_id === customer.token.subject
-- 6. deleteSupabaseUserAsAdmin(service, customer.token.subject)
--    Calls service.auth.admin.deleteUser(userId)
--    404 is treated as success (already deleted)
-- 7. On deleteUser failure: records attempt with error code, returns HTTP 503
-- 8. On deleteUser success: record_customer_deletion_attempt (no error_code)
-- 9. finish_customer_deletion(job_id) — deletes job row
--    On finish failure: returns { deleted: true, recoveryPending: true }
--
-- STORAGE OBJECT CLEANUP
-- =======================
-- deleteSupabaseUserAsAdmin calls auth.admin.deleteUser only.
-- It does NOT delete Supabase Storage objects.
-- Storage objects in buckets are NOT automatically deleted when auth.users
-- row is deleted. This is a known gap — storage cleanup requires a separate
-- process or Storage bucket lifecycle policy.
-- pravachana_uploads rows are blocked by the managed media guard (ERRCODE 23503).
-- The customer must transfer or remove managed media before deletion.
--
-- CROSS-CUSTOMER RECORD SAFETY
-- ==============================
-- begin_customer_deletion uses v_customer_id = p_auth_user_id throughout.
-- All DELETEs are scoped to that single UUID or its legacy firebase_uid.
-- The XP cross-reference check blocks deletion if another customer's ledger
-- references this customer's XP entries.
-- No email-based identity resolution is used for data deletion.
-- The active admin guard uses email only to BLOCK deletion, not to identify data.
--
-- TRANSACTION BLOCKS
-- ===================
-- Block 1 (BEGIN/COMMIT): preflight + support_tickets FK + email sync triggers
--   + OTP cleanup + notifications/support_tickets RLS lockdown
--   + rate limits table + deletion jobs table
-- Block 2 (BEGIN/COMMIT): XP immutable patch + erase_customer_xp + trigger
-- Block 3 (BEGIN/COMMIT): begin_customer_deletion + finish + record_attempt
-- Each block commits independently. If block 2 fails, block 1 is already
-- committed. Re-running is safe (CREATE OR REPLACE, IF NOT EXISTS guards).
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

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'support_tickets'
      AND column_name = 'user_email'
      AND data_type IN ('text', 'character varying')
  ) THEN
    RAISE EXCEPTION 'support_tickets.user_email must exist and be text/varchar.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'support_tickets'
      AND column_name = 'id' AND data_type = 'uuid'
  ) THEN
    RAISE EXCEPTION 'support_tickets.id must be uuid.';
  END IF;

  -- Halt if user_id already has non-null rows — requires manual review.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'support_tickets'
      AND column_name = 'user_id'
  ) THEN
    IF EXISTS (SELECT 1 FROM public.support_tickets WHERE user_id IS NOT NULL LIMIT 1) THEN
      RAISE EXCEPTION
        'support_tickets.user_id already has non-null rows. '
        'Run checklist item 1 before proceeding.';
    END IF;
  END IF;

  -- Verify pravachana_uploads exists and has owner_id column.
  -- owner_id FK is to auth.users(id), not public.users(id).
  -- The RPC checks it by casting to text — works because auth.users.id = public.users.id.
  IF to_regclass('public.pravachana_uploads') IS NULL THEN
    RAISE EXCEPTION
      'public.pravachana_uploads does not exist. '
      'The managed media guard in begin_customer_deletion requires it.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'pravachana_uploads'
      AND column_name = 'owner_id'
  ) THEN
    RAISE EXCEPTION
      'pravachana_uploads.owner_id column not found. '
      'Verified in dbschema.md: owner_id uuid NOT NULL FK -> auth.users(id). '
      'The managed media guard will fail without it.';
  END IF;
END;
$$;

-- ── 1. support_tickets.user_id column + FK ────────────────────────────────────
-- Adds user_id uuid column and FK to public.users(id) ON DELETE CASCADE.
-- NOT VALID means existing NULL rows are accepted without scanning.
-- VALIDATE then checks all existing rows — all are NULL so validation passes.
-- NOTE: Ticket anonymization is NOT performed here. See checklist item 1.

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
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.support_tickets'::regclass
        AND conname = 'support_tickets_user_id_fkey'
        AND confrelid = 'public.users'::regclass
        AND confdeltype = 'c'
    ) THEN
      RAISE EXCEPTION
        'support_tickets_user_id_fkey exists but targets wrong table or delete action. '
        'Manual review required.';
    END IF;
  END IF;
END;
$$;

ALTER TABLE public.support_tickets
  VALIDATE CONSTRAINT support_tickets_user_id_fkey;

-- ── 2. Email sync: public.users enforces verified auth email ──────────────────
-- SECURITY DEFINER trigger. Fires BEFORE INSERT OR UPDATE OF email on public.users.
-- Reads auth.users to get the confirmed email. Blocks non-service-role writes
-- that lack a verified Supabase Auth email.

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
-- auth_otps table confirmed present in dbschema.md.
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
-- DESTRUCTIVE: drops ALL existing policies on both tables, revokes authenticated
-- access, grants ALL to service_role only.
--
-- Verified access paths (from source):
--   notifications:   customer-notification-feed Edge Function only (service client)
--   support_tickets: support-tickets Edge Function only (service client)
-- Both use createServiceClient() with SUPABASE_SERVICE_ROLE_KEY.
-- service_role bypasses RLS regardless of policies.
-- No frontend code reads either table with an authenticated client.
--
-- Run checklist item 2 to see what policies currently exist before this runs.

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
  user_id           uuid    NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  action            text    NOT NULL CHECK (action IN ('device_token_register', 'support_ticket_create')),
  window_started_at timestamptz NOT NULL,
  request_count     integer NOT NULL CHECK (request_count > 0),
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
    WHEN 'device_token_register' THEN v_limit := 10; v_window_seconds := 60;
    WHEN 'support_ticket_create' THEN v_limit := 3;  v_window_seconds := 600;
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
-- Column name is 'firebase_uid' (matches actual migration 202612150001).
-- The reconcile-account-deletions Edge Function reads job.auth_user_id only.
-- begin_customer_deletion writes firebase_uid from v_legacy_firebase_uid.

CREATE TABLE IF NOT EXISTS public.customer_deletion_jobs (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id        uuid,
  auth_user_id      uuid,
  firebase_uid      text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  attempt_count     integer     NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_attempted_at timestamptz,
  last_error_code   text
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
-- CANNOT VERIFY: Whether sadhana_xp.immutable() currently exists or its body.
-- The DO $$ block is safe: it only executes if sadhana_xp schema exists.
-- If sadhana_xp schema is absent, this block is a no-op.
--
-- The patch adds ONE narrow exception to the append-only rule:
--   DELETE is allowed ONLY when ALL of:
--     (a) TG_OP = 'DELETE'
--     (b) current_setting('app.harived_account_deletion', true) = 'on'
--     (c) auth.role() = 'service_role'
-- XP calculation, awarding, and ledger logic are NOT changed.
-- The session variable is set/unset within erase_customer_xp() only.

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
-- service_role only. Deletes all XP data for one customer UUID.
-- Requires all 10 XP tables to exist — halts with ERRCODE 55000 if any missing.
-- Blocks if another customer's ledger references this customer's entries.
-- Called by: (a) users_erase_customer_xp_before_delete trigger (profile-exists path)
--            (b) begin_customer_deletion directly (no-profile path)
-- Does NOT change XP calculation or awarding logic.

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

-- Trigger: fires BEFORE DELETE on public.users, erases XP before cascade.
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
-- Called by delete-account Edge Function:
--   service.rpc('begin_customer_deletion', {
--     p_user_id: customer.profile?.id ?? null,
--     p_auth_user_id: customer.token.subject })
--
-- CROSS-CUSTOMER SAFETY:
--   v_customer_id = p_auth_user_id throughout. All DELETEs are scoped to
--   that single UUID or its legacy firebase_uid read from public.users.
--   No email-based data deletion. No caller-supplied firebase_uid.
--
-- TABLES DELETED EXPLICITLY (not covered by CASCADE from public.users):
--   sadhana_progress     — FK to auth.users(id), not public.users
--   sadhana_practice_log — FK to auth.users(id), not public.users
--   sadhana_milestones   — FK to auth.users(id), not public.users
--   user_device_tokens   — FK to public.users(id) CASCADE, but deleted first
--   sessions             — FK to public.users(id) CASCADE, but deleted first
--   support_tickets      — FK to public.users(id) CASCADE (after this script)
--   notifications        — array element removal only (row not deleted)
--   firebase_uid tables  — FK to public.users(firebase_uid) CASCADE, but
--                          deleted explicitly for clarity and dual-identity
--   customer_sadhana_practice_sessions — dual-identity, deleted explicitly
--
-- TABLES HANDLED BY CASCADE from DELETE public.users:
--   sessions.user_id CASCADE
--   user_device_tokens.user_id CASCADE
--   support_tickets.user_id CASCADE (after this script adds FK)
--   customer_sadhana_practice_sessions.customer_id CASCADE (after GRATITUDE script)
--   spiritual_milestone_awards.customer_id CASCADE (after migration 202612130001)
--   customer_endpoint_rate_limits.user_id CASCADE
--   All firebase_uid FK tables CASCADE from public.users(firebase_uid)
--
-- TABLES NOT DELETED (by design):
--   pravachanas — created_by/updated_by nullified, content preserved
--   chant_admin_bindings — inactive admin bindings removed only
--   auth.users — deleted by deleteSupabaseUserAsAdmin in Edge Function
--
-- STORAGE OBJECTS: NOT deleted. See header note. Managed media is blocked
-- by the pravachana_uploads guard (ERRCODE 23503 -> HTTP 409).

CREATE OR REPLACE FUNCTION public.begin_customer_deletion(
  p_user_id      uuid,
  p_auth_user_id uuid
)
RETURNS TABLE (
  job_id       uuid,
  profile_id   uuid,
  auth_user_id uuid,
  firebase_uid text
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
  -- p_user_id must equal p_auth_user_id when both supplied (Supabase Auth only).
  IF p_auth_user_id IS NULL
     OR (p_user_id IS NOT NULL AND p_user_id <> p_auth_user_id) THEN
    RAISE EXCEPTION 'A verified Supabase Auth identity is required'
      USING ERRCODE = '22023';
  END IF;
  v_customer_id := p_auth_user_id;

  -- Verify auth.users row exists.
  SELECT au.email INTO v_auth_email
    FROM auth.users AS au WHERE au.id = p_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supabase Auth identity was not found' USING ERRCODE = 'P0002';
  END IF;

  -- Read profile. Lock row to prevent concurrent deletion.
  SELECT customer.email, customer.firebase_uid
    INTO v_profile_email, v_legacy_firebase_uid
    FROM public.users AS customer
    WHERE customer.id = v_customer_id FOR UPDATE;
  v_profile_exists := FOUND;

  -- Managed media guard.
  -- pravachana_uploads.owner_id FK -> auth.users(id).
  -- Cast to text for comparison because owner_id is uuid.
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

  -- Idempotency: return existing job if present.
  SELECT count(*)::integer INTO v_matching_jobs
    FROM public.customer_deletion_jobs AS j WHERE j.auth_user_id = p_auth_user_id;
  IF v_matching_jobs > 1 THEN
    RAISE EXCEPTION 'Supabase identity maps to multiple pending deletion jobs'
      USING ERRCODE = '23505';
  ELSIF v_matching_jobs = 1 THEN
    SELECT j.id, j.profile_id, j.auth_user_id, j.firebase_uid
      INTO job_id, profile_id, auth_user_id, firebase_uid
      FROM public.customer_deletion_jobs AS j
      WHERE j.auth_user_id = p_auth_user_id FOR UPDATE;
    IF auth_user_id IS DISTINCT FROM p_auth_user_id
       OR (profile_id IS NOT NULL AND profile_id IS DISTINCT FROM p_auth_user_id) THEN
      RAISE EXCEPTION 'Pending deletion job does not match the verified customer'
        USING ERRCODE = '23505';
    END IF;
    RETURN NEXT; RETURN;
  END IF;

  -- Active admin guard (uses email to BLOCK, not to identify data).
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
      SELECT 1 FROM public.admin_users WHERE lower(email) = lower($1) AND is_active
    )' INTO v_is_active_admin USING v_auth_email;
    IF v_is_active_admin THEN
      RAISE EXCEPTION 'Administrator accounts require a separate audited offboarding process'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Create deletion job.
  INSERT INTO public.customer_deletion_jobs (profile_id, auth_user_id, firebase_uid)
    VALUES (
      CASE WHEN v_profile_exists THEN v_customer_id ELSE NULL END,
      p_auth_user_id,
      v_legacy_firebase_uid
    )
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_job_id;

  IF v_job_id IS NULL THEN
    SELECT j.id, j.profile_id, j.auth_user_id, j.firebase_uid
      INTO job_id, profile_id, auth_user_id, firebase_uid
      FROM public.customer_deletion_jobs AS j
      WHERE j.auth_user_id = p_auth_user_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Deletion job could not be recovered' USING ERRCODE = '40001';
    END IF;
    IF auth_user_id IS DISTINCT FROM p_auth_user_id
       OR (profile_id IS NOT NULL AND profile_id IS DISTINCT FROM p_auth_user_id) THEN
      RAISE EXCEPTION 'Pending deletion job does not match the verified customer'
        USING ERRCODE = '23505';
    END IF;
    RETURN NEXT; RETURN;
  END IF;

  -- Delete device tokens and custom sessions (also covered by CASCADE after users delete).
  IF to_regclass('public.user_device_tokens') IS NOT NULL THEN
    DELETE FROM public.user_device_tokens WHERE user_id = v_customer_id;
  END IF;
  IF to_regclass('public.sessions') IS NOT NULL THEN
    DELETE FROM public.sessions WHERE user_id = v_customer_id;
  END IF;

  -- Remove customer from notification target arrays (does not delete notification rows).
  UPDATE public.notifications
    SET target_user_ids = array_remove(coalesce(target_user_ids, ARRAY[]::uuid[]), v_customer_id)
    WHERE v_customer_id = ANY(coalesce(target_user_ids, ARRAY[]::uuid[]));

  -- Delete owned support tickets (also covered by CASCADE after users delete).
  DELETE FROM public.support_tickets WHERE user_id = v_customer_id;

  -- Delete sadhana_progress and sadhana_practice_log.
  -- sadhana_progress.user_id FK -> auth.users(id) — NOT cascaded by public.users delete.
  -- sadhana_progress.firebase_uid FK -> public.users(firebase_uid) — IS cascaded.
  -- sadhana_practice_log.user_id FK -> auth.users(id) — NOT cascaded.
  -- sadhana_practice_log.firebase_uid FK -> public.users(firebase_uid) — IS cascaded.
  -- Explicit deletion here handles both identity columns safely.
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

  -- Delete firebase_uid-keyed tables (all have FK -> public.users(firebase_uid) CASCADE,
  -- but deleted explicitly here for clarity and to handle the dual-identity case).
  IF v_legacy_firebase_uid IS NOT NULL THEN
    FOR v_cleanup IN SELECT * FROM (VALUES
      ('sadhana_journeys',            'firebase_uid'),
      ('spiritual_journey_events',    'firebase_uid'),
      ('spiritual_milestone_awards',  'firebase_uid'),
      ('spiritual_reflections',       'firebase_uid'),
      ('user_meditation_reflections', 'firebase_uid'),
      ('user_meditation_sessions',    'firebase_uid'),
      ('user_meditation_preferences', 'firebase_uid')
    ) AS t(table_name, identity_column)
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
        EXECUTE format('DELETE FROM public.%I WHERE %I = $1',
          v_cleanup.table_name, v_cleanup.identity_column)
          USING v_legacy_firebase_uid;
      END IF;
    END LOOP;

    -- Chant data via chant_identities (no FK to public.users — standalone).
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
      IF to_regclass('public.chant_admin_bindings') IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'chant_admin_bindings'
             AND column_name = 'firebase_uid'
         ) THEN
        EXECUTE 'DELETE FROM public.chant_admin_bindings WHERE firebase_uid = $1'
          USING v_legacy_firebase_uid;
      END IF;
    END IF;
  END IF;

  -- customer_sadhana_practice_sessions (dual-identity, also CASCADE from public.users).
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

  -- sadhana_milestones.user_id FK -> auth.users(id) — NOT cascaded by public.users delete.
  IF to_regclass('public.sadhana_milestones') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'sadhana_milestones'
         AND column_name = 'user_id'
     ) THEN
    EXECUTE 'DELETE FROM public.sadhana_milestones WHERE user_id = $1' USING v_customer_id;
  END IF;

  -- Erase XP (only if no profile — trigger handles the profile-exists path).
  IF NOT v_profile_exists THEN
    PERFORM public.erase_customer_xp(v_customer_id);
  END IF;

  -- Nullify pravachanas authorship (preserve content).
  -- pravachanas.created_by/updated_by FK -> auth.users(id).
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

  -- Remove inactive admin chant bindings (uses profile email, not for data deletion).
  IF v_profile_email IS NOT NULL
     AND to_regclass('public.admin_users') IS NOT NULL
     AND to_regclass('public.chant_admin_bindings') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'admin_users'
         AND column_name IN ('id', 'email', 'is_active')
       GROUP BY table_name HAVING count(*) = 3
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

  -- Delete public.users row. This triggers erase_customer_xp_before_user_delete
  -- (for the profile-exists path) and cascades to all FK tables.
  DELETE FROM public.users WHERE id = v_customer_id;

  job_id       := v_job_id;
  profile_id   := CASE WHEN v_profile_exists THEN v_customer_id ELSE NULL END;
  auth_user_id := p_auth_user_id;
  firebase_uid := v_legacy_firebase_uid;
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
-- POST-EXECUTION VERIFICATION QUERIES
-- =============================================================================

-- 1. Confirm customer_deletion_jobs schema (column is 'firebase_uid'):
-- SELECT column_name, data_type, is_nullable
-- FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'customer_deletion_jobs'
-- ORDER BY ordinal_position;

-- 2. Confirm RPCs exist:
-- SELECT routine_name FROM information_schema.routines
-- WHERE routine_schema = 'public'
--   AND routine_name IN (
--     'begin_customer_deletion','finish_customer_deletion',
--     'record_customer_deletion_attempt','erase_customer_xp',
--     'consume_customer_rate_limit','cleanup_expired_otps')
-- ORDER BY routine_name;

-- 3. Confirm notifications and support_tickets RLS with no open policies:
-- SELECT tablename, rowsecurity FROM pg_tables
-- WHERE schemaname = 'public' AND tablename IN ('notifications','support_tickets');
-- SELECT count(*) FROM pg_policies
-- WHERE schemaname = 'public' AND tablename IN ('notifications','support_tickets');
-- Expected: rowsecurity=true, count=0

-- 4. Confirm begin_customer_deletion signature:
-- SELECT pg_get_function_arguments(oid) FROM pg_proc
-- WHERE proname = 'begin_customer_deletion' AND pronamespace = 'public'::regnamespace;
-- Expected: exactly one row: p_user_id uuid, p_auth_user_id uuid

-- 5. Confirm support_tickets.user_id FK:
-- SELECT conname, confdeltype FROM pg_constraint
-- WHERE conrelid = 'public.support_tickets'::regclass
--   AND conname = 'support_tickets_user_id_fkey';
-- Expected: confdeltype = 'c' (CASCADE)
