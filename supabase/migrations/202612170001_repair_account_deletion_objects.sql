BEGIN;

DO $preflight$
DECLARE
  v_type text;
  v_udt text;
  v_nullable text;
  v_column record;
  v_has_owner boolean;
  v_table text;
BEGIN
  IF to_regclass('public.users') IS NULL
     OR to_regclass('public.notifications') IS NULL
     OR to_regclass('public.support_tickets') IS NULL
     OR to_regclass('public.pravachana_uploads') IS NULL
     OR to_regclass('auth.users') IS NULL
     OR to_regclass('public.sadhana_progress') IS NULL
     OR to_regclass('public.sadhana_practice_log') IS NULL THEN
    RAISE EXCEPTION 'Account deletion repair requires the reviewed Auth, customer, notification, support, media, and Sadhana tables';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'users'
      AND column_name = 'id'
      AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_attribute a
      ON a.attrelid = c.conrelid
     AND a.attnum = c.conkey[1]
    WHERE c.conrelid = 'public.users'::regclass
      AND c.contype IN ('p', 'u')
      AND cardinality(c.conkey) = 1
      AND a.attname = 'id'
  ) THEN
    RAISE EXCEPTION 'public.users.id must be a UUID primary key or unique key';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users'
      AND column_name = 'email'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users'
      AND column_name = 'firebase_uid'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users'
      AND column_name = 'id' AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users'
      AND column_name = 'email'
  ) THEN
    RAISE EXCEPTION 'Required Auth and customer identity columns are missing';
  END IF;

  SELECT data_type, udt_name
    INTO v_type, v_udt
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'notifications'
      AND column_name = 'target_user_ids';
  IF v_type IS DISTINCT FROM 'ARRAY' OR v_udt IS DISTINCT FROM '_uuid' THEN
    RAISE EXCEPTION 'public.notifications.target_user_ids must be uuid[]';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'support_tickets'
      AND column_name = 'id' AND data_type = 'uuid'
  ) THEN
    RAISE EXCEPTION 'public.support_tickets.id must be UUID';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_attribute a
      ON a.attrelid = c.conrelid
     AND a.attnum = c.conkey[1]
    WHERE c.conrelid = 'public.support_tickets'::regclass
      AND c.contype IN ('p', 'u')
      AND cardinality(c.conkey) = 1
      AND a.attname = 'id'
  ) THEN
    RAISE EXCEPTION 'public.support_tickets.id must be a primary key or unique key';
  END IF;

  FOR v_column IN
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'support_tickets'
      AND column_name IN ('title', 'description', 'status', 'admin_reply', 'user_name', 'user_email')
  LOOP
    IF v_column.data_type NOT IN ('text', 'character varying') THEN
      RAISE EXCEPTION 'public.support_tickets.% must be text or varchar', v_column.column_name;
    END IF;
  END LOOP;

  IF (
    SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'support_tickets'
      AND column_name IN ('title', 'description', 'status', 'admin_reply', 'user_name', 'user_email')
  ) <> 6 THEN
    RAISE EXCEPTION 'public.support_tickets does not match the reviewed application schema';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'pravachana_uploads'
      AND column_name IN ('owner_id', 'user_id', 'firebase_uid')
  ) INTO v_has_owner;
  IF NOT v_has_owner THEN
    RAISE EXCEPTION 'public.pravachana_uploads has no recognized ownership column; refusing to weaken the managed-media guard';
  END IF;

  FOREACH v_table IN ARRAY ARRAY[
    'sadhana_progress'::text,
    'sadhana_practice_log'::text
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = v_table
        AND column_name IN ('user_id', 'firebase_uid')
    ) THEN
      RAISE EXCEPTION 'public.% has no recognized owner identity column', v_table;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('sadhana_progress', 'sadhana_practice_log')
      AND (
        (column_name = 'user_id' AND data_type NOT IN ('text', 'character varying', 'uuid'))
        OR (column_name = 'firebase_uid' AND data_type NOT IN ('text', 'character varying'))
      )
  ) THEN
    RAISE EXCEPTION 'Sadhana owner identity columns have unsupported types';
  END IF;

  SELECT data_type
    INTO v_type
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'support_tickets'
      AND column_name = 'user_id';
  SELECT is_nullable
    INTO v_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'support_tickets'
      AND column_name = 'user_id';
  IF v_type IS NOT NULL AND (v_type <> 'uuid' OR v_nullable <> 'YES') THEN
    RAISE EXCEPTION 'Existing public.support_tickets.user_id must be nullable UUID; manual review required';
  END IF;

  IF to_regclass('public.customer_deletion_jobs') IS NOT NULL THEN
    RAISE NOTICE 'customer_deletion_jobs already exists; its shape will be checked before use';
  END IF;
END;
$preflight$;

ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS user_id uuid;

DO $ticket_fk$
DECLARE
  v_column smallint;
  v_constraint record;
  v_existing_owner boolean;
BEGIN
  SELECT attnum INTO v_column
    FROM pg_attribute
    WHERE attrelid = 'public.support_tickets'::regclass
      AND attname = 'user_id'
      AND NOT attisdropped;

  SELECT conname, confrelid, confdeltype, confupdtype, confmatchtype,
         condeferrable, condeferred, conkey, confkey, convalidated
    INTO v_constraint
    FROM pg_constraint
    WHERE conrelid = 'public.support_tickets'::regclass
      AND conname = 'support_tickets_user_id_fkey'
      AND contype = 'f';

  IF FOUND THEN
    IF v_constraint.confrelid <> 'public.users'::regclass
       OR v_constraint.confdeltype <> 'c'
       OR v_constraint.confupdtype <> 'a'
       OR v_constraint.confmatchtype <> 's'
       OR v_constraint.condeferrable
       OR v_constraint.condeferred
       OR v_constraint.conkey <> ARRAY[v_column]::smallint[]
       OR v_constraint.confkey <> ARRAY[(
         SELECT attnum FROM pg_attribute
         WHERE attrelid = 'public.users'::regclass
           AND attname = 'id'
           AND NOT attisdropped
       )]::smallint[] THEN
      RAISE EXCEPTION 'support_tickets_user_id_fkey exists with an incompatible definition';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1
      FROM pg_constraint c
      WHERE c.conrelid = 'public.support_tickets'::regclass
        AND c.contype = 'f'
        AND v_column = ANY(c.conkey)
    ) THEN
      RAISE EXCEPTION 'A different foreign key already involves support_tickets.user_id; manual review required';
    END IF;

    EXECUTE 'SELECT EXISTS (
      SELECT 1 FROM public.support_tickets WHERE user_id IS NOT NULL
    )' INTO v_existing_owner;
    IF v_existing_owner THEN
      RAISE EXCEPTION 'Existing support_tickets.user_id values need manual ownership verification before adding a foreign key';
    END IF;

    ALTER TABLE public.support_tickets
      ADD CONSTRAINT support_tickets_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id)
      ON DELETE CASCADE NOT VALID;
  END IF;
END;
$ticket_fk$;

ALTER TABLE public.support_tickets
  VALIDATE CONSTRAINT support_tickets_user_id_fkey;

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
DO $support_grants$
DECLARE
  v_columns text;
BEGIN
  SELECT string_agg(format('%I', attname), ', ')
    INTO v_columns
    FROM pg_attribute
    WHERE attrelid = 'public.support_tickets'::regclass
      AND attnum > 0
      AND NOT attisdropped;

  IF v_columns IS NOT NULL THEN
    EXECUTE format(
      'REVOKE SELECT (%1$s), INSERT (%1$s), UPDATE (%1$s), REFERENCES (%1$s)
       ON TABLE public.support_tickets FROM PUBLIC, anon, authenticated',
      v_columns
    );
  END IF;
END;
$support_grants$;
REVOKE ALL ON public.support_tickets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.support_tickets TO service_role;

CREATE TABLE IF NOT EXISTS public.customer_deletion_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid,
  auth_user_id uuid,
  legacy_firebase_uid text,
  created_at timestamptz NOT NULL DEFAULT now(),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_attempted_at timestamptz,
  last_error_code text
);

DO $job_shape$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'customer_deletion_jobs'
      AND column_name = 'id' AND data_type = 'uuid'
      AND is_nullable = 'NO' AND column_default IS NOT NULL
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'customer_deletion_jobs'
      AND column_name = 'profile_id' AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'customer_deletion_jobs'
      AND column_name = 'auth_user_id' AND data_type = 'uuid'
      AND is_nullable = 'YES'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'customer_deletion_jobs'
      AND column_name = 'legacy_firebase_uid' AND data_type = 'text'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'customer_deletion_jobs'
      AND column_name = 'created_at' AND data_type = 'timestamp with time zone'
      AND is_nullable = 'NO' AND column_default IS NOT NULL
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'customer_deletion_jobs'
      AND column_name = 'attempt_count' AND data_type = 'integer'
      AND is_nullable = 'NO' AND column_default = '0'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'customer_deletion_jobs'
      AND column_name = 'last_attempted_at' AND data_type = 'timestamp with time zone'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'customer_deletion_jobs'
      AND column_name = 'last_error_code' AND data_type = 'text'
  ) THEN
    RAISE EXCEPTION 'public.customer_deletion_jobs has an incompatible or incomplete shape';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_attribute a
      ON a.attrelid = c.conrelid
     AND a.attnum = c.conkey[1]
    WHERE c.conrelid = 'public.customer_deletion_jobs'::regclass
      AND c.contype = 'p'
      AND cardinality(c.conkey) = 1
      AND a.attname = 'id'
  ) THEN
    RAISE EXCEPTION 'customer_deletion_jobs.id must be its primary key';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.customer_deletion_jobs'::regclass
      AND conname = 'customer_deletion_jobs_attempt_count_check'
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%attempt_count >= 0%'
  ) THEN
    RAISE EXCEPTION 'customer_deletion_jobs attempt_count check constraint is missing';
  END IF;
END;
$job_shape$;

CREATE UNIQUE INDEX IF NOT EXISTS customer_deletion_jobs_auth_user_idx
  ON public.customer_deletion_jobs (auth_user_id)
  WHERE auth_user_id IS NOT NULL;

DO $job_index$
DECLARE
  v_index oid;
BEGIN
  SELECT indexrelid INTO v_index
    FROM pg_index
    WHERE indrelid = 'public.customer_deletion_jobs'::regclass
      AND indexrelid = 'public.customer_deletion_jobs_auth_user_idx'::regclass;
  IF NOT FOUND
     OR NOT (SELECT indisunique FROM pg_index WHERE indexrelid = v_index)
     OR NOT (SELECT indpred IS NOT NULL FROM pg_index WHERE indexrelid = v_index)
     OR pg_get_indexdef(v_index) NOT ILIKE '%(auth_user_id)%'
     OR pg_get_expr((SELECT indpred FROM pg_index WHERE indexrelid = v_index), 'public.customer_deletion_jobs'::regclass)
       NOT ILIKE '%auth_user_id IS NOT NULL%' THEN
    RAISE EXCEPTION 'customer_deletion_jobs_auth_user_idx has an incompatible definition';
  END IF;
END;
$job_index$;

ALTER TABLE public.customer_deletion_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_deletion_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.customer_deletion_jobs TO service_role;

DO $xp_immutable$
BEGIN
  IF to_regnamespace('sadhana_xp') IS NOT NULL THEN
    EXECUTE $ddl$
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
      $body$;
    $ddl$;
  END IF;
END;
$xp_immutable$;

DO $xp_helper$
BEGIN
  IF to_regprocedure('public.erase_customer_xp(uuid)') IS NULL THEN
    EXECUTE $ddl$
      CREATE FUNCTION public.erase_customer_xp(p_customer_id uuid)
      RETURNS void
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = pg_catalog, public, auth
      AS $body$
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
      $body$;
    $ddl$;
  END IF;
END;
$xp_helper$;

REVOKE ALL ON FUNCTION public.erase_customer_xp(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_customer_xp(uuid)
  TO service_role;

DO $xp_trigger_function$
BEGIN
  IF to_regprocedure('public.erase_customer_xp_before_user_delete()') IS NULL THEN
    EXECUTE $ddl$
      CREATE FUNCTION public.erase_customer_xp_before_user_delete()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = pg_catalog, public, auth
      AS $body$
      BEGIN
        PERFORM public.erase_customer_xp(OLD.id);
        RETURN OLD;
      END;
      $body$;
    $ddl$;
  END IF;
END;
$xp_trigger_function$;

REVOKE ALL ON FUNCTION public.erase_customer_xp_before_user_delete()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_customer_xp_before_user_delete()
  TO service_role;

DO $xp_trigger$
DECLARE
  v_function oid := 'public.erase_customer_xp_before_user_delete()'::regprocedure;
  v_trigger_function oid;
BEGIN
  SELECT tgfoid INTO v_trigger_function
    FROM pg_trigger
    WHERE tgrelid = 'public.users'::regclass
      AND tgname = 'users_erase_customer_xp_before_delete'
      AND NOT tgisinternal;

  IF FOUND THEN
    IF v_trigger_function <> v_function THEN
      RAISE EXCEPTION 'users_erase_customer_xp_before_delete exists with an unexpected function';
    END IF;
  ELSE
    CREATE TRIGGER users_erase_customer_xp_before_delete
      BEFORE DELETE ON public.users
      FOR EACH ROW
      EXECUTE FUNCTION public.erase_customer_xp_before_user_delete();
  END IF;
END;
$xp_trigger$;

DO $rpc_absence$
BEGIN
  IF to_regprocedure('public.begin_customer_deletion(uuid,uuid)') IS NOT NULL
     OR to_regprocedure('public.record_customer_deletion_attempt(uuid,text)') IS NOT NULL
     OR to_regprocedure('public.finish_customer_deletion(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'An account-deletion RPC already exists; inspect it before applying this repair';
  END IF;
END;
$rpc_absence$;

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

CREATE FUNCTION public.finish_customer_deletion(p_job_id uuid)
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

CREATE FUNCTION public.record_customer_deletion_attempt(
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
