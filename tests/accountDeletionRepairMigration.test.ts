import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migration = readFileSync(
  'supabase/migrations/202612170001_repair_account_deletion_objects.sql',
  'utf8',
);

function createSchema(mediaDefinition: string) {
  return `
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.role() RETURNS text
  LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.role', true) $$;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE TABLE public.users (
  id uuid PRIMARY KEY,
  email text,
  firebase_uid text
);
CREATE TABLE public.notifications (target_user_ids uuid[]);
CREATE TABLE public.support_tickets (
  id uuid PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL,
  status text NOT NULL,
  admin_reply text,
  user_name text NOT NULL,
  user_email text NOT NULL
);
CREATE TABLE public.sadhana_progress (user_id text, firebase_uid text);
CREATE TABLE public.sadhana_practice_log (user_id text);
${mediaDefinition}
`;
}

test('repair migration restores the account-deletion schema and service-role RPCs', async () => {
  const db = new PGlite();
  try {
    await db.exec(createSchema(`
CREATE TABLE public.pravachana_uploads (
  owner_id uuid,
  firebase_uid text
);`));
    await db.exec(migration);

    const objects = await db.query<{
      jobs_rls: boolean;
      tickets_user_id_type: string;
      ticket_fk_validated: boolean;
      ticket_fk_delete_action: string;
      begin_security_definer: boolean;
      begin_arg_names: string[];
      begin_service_role: boolean;
      begin_anon: boolean;
      finish_service_role: boolean;
      record_service_role: boolean;
      record_arg_names: string[];
      helper_search_path: string[];
    }>(`
      SELECT
        (SELECT relrowsecurity FROM pg_class
          WHERE oid = 'public.customer_deletion_jobs'::regclass) AS jobs_rls,
        (SELECT data_type FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'support_tickets'
            AND column_name = 'user_id') AS tickets_user_id_type,
        (SELECT convalidated FROM pg_constraint
          WHERE conrelid = 'public.support_tickets'::regclass
            AND conname = 'support_tickets_user_id_fkey') AS ticket_fk_validated,
        (SELECT confdeltype::text FROM pg_constraint
          WHERE conrelid = 'public.support_tickets'::regclass
            AND conname = 'support_tickets_user_id_fkey') AS ticket_fk_delete_action,
        (SELECT prosecdef FROM pg_proc
          WHERE oid = 'public.begin_customer_deletion(uuid,uuid)'::regprocedure) AS begin_security_definer,
        (SELECT proargnames FROM pg_proc
          WHERE oid = 'public.begin_customer_deletion(uuid,uuid)'::regprocedure) AS begin_arg_names,
        has_function_privilege('service_role', 'public.begin_customer_deletion(uuid,uuid)', 'EXECUTE')
          AS begin_service_role,
        has_function_privilege('anon', 'public.begin_customer_deletion(uuid,uuid)', 'EXECUTE')
          AS begin_anon,
        has_function_privilege('service_role', 'public.finish_customer_deletion(uuid)', 'EXECUTE')
          AS finish_service_role,
        has_function_privilege('service_role', 'public.record_customer_deletion_attempt(uuid,text)', 'EXECUTE')
          AS record_service_role,
        (SELECT proargnames FROM pg_proc
          WHERE oid = 'public.record_customer_deletion_attempt(uuid,text)'::regprocedure) AS record_arg_names,
        (SELECT proconfig FROM pg_proc
          WHERE oid = 'public.begin_customer_deletion(uuid,uuid)'::regprocedure) AS helper_search_path
    `);

    assert.deepEqual(objects.rows[0], {
      jobs_rls: true,
      tickets_user_id_type: 'uuid',
      ticket_fk_validated: true,
      ticket_fk_delete_action: 'c',
      begin_security_definer: true,
      begin_arg_names: ['p_user_id', 'p_auth_user_id', 'job_id', 'profile_id', 'auth_user_id', 'legacy_firebase_uid'],
      begin_service_role: true,
      begin_anon: false,
      finish_service_role: true,
      record_service_role: true,
      record_arg_names: ['p_job_id', 'p_error_code'],
      helper_search_path: ['search_path=pg_catalog, public, auth'],
    });
  } finally {
    await db.close();
  }
});

test('repair migration stops if managed-media ownership cannot be verified', async () => {
  const db = new PGlite();
  try {
    await db.exec(createSchema('CREATE TABLE public.pravachana_uploads (storage_key text);'));

    await assert.rejects(
      db.exec(migration),
      /no recognized ownership column; refusing to weaken the managed-media guard/,
    );
    await db.exec('ROLLBACK');

    const createdJobTable = await db.query<{ exists: boolean }>(
      `SELECT to_regclass('public.customer_deletion_jobs') IS NOT NULL AS exists`,
    );
    assert.equal(createdJobTable.rows[0].exists, false);
  } finally {
    await db.close();
  }
});
