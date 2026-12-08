import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migration = readFileSync(
  'supabase/migrations/202612160002_account_deletion_legacy_identity.sql',
  'utf8',
);

test('customers cannot insert or change legacy Firebase identity used by deletion', async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.role() RETURNS text
      LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.role', true) $$;
    CREATE TABLE public.users (
      id uuid PRIMARY KEY,
      firebase_uid text UNIQUE,
      email text,
      full_name text
    );
  `);
  await db.exec(migration);
  await db.exec("SET request.jwt.claim.role = 'service_role'");
  await db.query(
    'INSERT INTO public.users (id,firebase_uid,email,full_name) VALUES ($1,$2,$3,$4)',
    [
      'fa70b7bb-593a-4a2d-b1ef-c1c84cb6434c',
      'firebase-owned-by-profile',
      'customer@example.test',
      'Customer',
    ],
  );

  await db.exec("SET request.jwt.claim.role = 'authenticated'");
  await assert.rejects(
    db.query(
      'UPDATE public.users SET firebase_uid = $1 WHERE id = $2',
      ['firebase-other-customer', 'fa70b7bb-593a-4a2d-b1ef-c1c84cb6434c'],
    ),
    (error: unknown) => error instanceof Error
      && error.message.includes('Legacy Firebase identity cannot be changed'),
  );
  await assert.rejects(
    db.query(
      'INSERT INTO public.users (id,firebase_uid,email,full_name) VALUES ($1,$2,$3,$4)',
      [
        'bb3e2886-2037-42d9-98e4-4917f9d1f5e1',
        'firebase-injected-by-customer',
        'other@example.test',
        'Other',
      ],
    ),
    (error: unknown) => error instanceof Error
      && error.message.includes('Legacy Firebase identity can only be assigned'),
  );

  await db.exec("SET request.jwt.claim.role = 'service_role'");
  await db.query(
    'UPDATE public.users SET firebase_uid = $1 WHERE id = $2',
    ['firebase-remapped-by-operator', 'fa70b7bb-593a-4a2d-b1ef-c1c84cb6434c'],
  );
  const result = await db.query<{ firebase_uid: string }>(
    'SELECT firebase_uid FROM public.users WHERE id = $1',
    ['fa70b7bb-593a-4a2d-b1ef-c1c84cb6434c'],
  );
  assert.equal(result.rows[0].firebase_uid, 'firebase-remapped-by-operator');
});
