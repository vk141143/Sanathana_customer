import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const policySql = await readFile(new URL('../supabase_emotions.sql', import.meta.url), 'utf8');
const adminMigration = await readFile(
  new URL('../supabase/migrations/202611170001_customer_xp.sql', import.meta.url),
  'utf8',
);
const trustedAdminHelper = adminMigration.match(
  /create function sadhana_xp\.admin_actor\(p_write boolean default false,p_publish boolean default false\)[\s\S]*?\$\$;/i,
)?.[0];

const activeId = '10000000-0000-4000-8000-000000000001';
const inactiveId = '10000000-0000-4000-8000-000000000002';
const adminId = '20000000-0000-4000-8000-000000000001';
const customerId = '20000000-0000-4000-8000-000000000002';

async function createDatabase(includeTrustedHelper: boolean): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema storage;
    create schema sadhana_xp;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::uuid
    $$;
    create table storage.buckets(id text primary key, name text not null, public boolean not null default false);
    create table storage.objects(
      id uuid primary key default gen_random_uuid(),
      bucket_id text not null,
      name text not null
    );
    alter table storage.objects enable row level security;
    grant usage on schema public, auth, storage, sadhana_xp to anon, authenticated, service_role;
    grant all on storage.objects to anon, authenticated, service_role;
    grant select, insert, update, delete on storage.buckets to anon, authenticated, service_role;
  `);

  if (includeTrustedHelper) {
    assert.ok(trustedAdminHelper, 'the repository must retain the verified admin authorization helper');
    await db.exec(`
      create table public.admin_users(
        id uuid primary key,
        email text not null unique,
        role text not null,
        is_active boolean not null
      );
      create table auth.users(
        id uuid primary key,
        email text,
        email_confirmed_at timestamptz
      );
      grant select on public.admin_users, auth.users to authenticated;
    `);
    await db.exec(trustedAdminHelper);
    await db.exec(`
      insert into public.admin_users values
        ('${adminId}', 'editor@example.test', 'editor', true);
      insert into auth.users values
        ('${adminId}', 'editor@example.test', now()),
        ('${customerId}', 'customer@example.test', now());
    `);
  }

  await db.exec(policySql);
  return db;
}

async function setIdentity(db: PGlite, role: 'anon' | 'authenticated', id?: string): Promise<void> {
  const claims = id
    ? JSON.stringify({ sub: id, role })
    : JSON.stringify({ role });
  await db.exec(`select set_config('request.jwt.claims', '${claims}', false); set role ${role};`);
}

test('emotions SQL replaces permissive policies and scopes reads and writes to the verified admin helper', async () => {
  assert.ok(trustedAdminHelper, 'the repository must retain the verified admin authorization helper');
  const db = await createDatabase(true);
  try {
    await db.exec(`
      insert into public.emotions(id, name, is_active) values
        ('${activeId}', 'Active emotion', true),
        ('${inactiveId}', 'Inactive emotion', false);
      insert into storage.objects(bucket_id, name) values ('emotions', 'public.jpg');

      drop policy "emotions_public_read" on storage.objects;
      drop policy "emotions_public_select" on public.emotions;
      drop policy "emotions_admin_insert" on public.emotions;
      drop policy "emotions_admin_update" on public.emotions;
      drop policy "emotions_admin_delete" on public.emotions;
      drop policy "emotions_admin_insert" on storage.objects;
      drop policy "emotions_admin_update" on storage.objects;
      drop policy "emotions_admin_delete" on storage.objects;
      create policy "emotions_public_read" on storage.objects for select using (bucket_id = 'emotions');
      create policy "emotions_anon_upload" on storage.objects for insert with check (bucket_id = 'emotions');
      create policy "emotions_anon_update" on storage.objects for update using (bucket_id = 'emotions');
      create policy "emotions_anon_delete" on storage.objects for delete using (bucket_id = 'emotions');
      create policy "emotions_anon_select" on public.emotions for select using (true);
      create policy "emotions_anon_insert" on public.emotions for insert with check (true);
      create policy "emotions_anon_update" on public.emotions for update using (true);
      create policy "emotions_anon_delete" on public.emotions for delete using (true);
    `);

    await db.exec(policySql);
    await db.exec(policySql);

    const policyNames = await db.query<{ policyname: string }>(`
      select policyname from pg_policies
      where (schemaname = 'public' and tablename = 'emotions')
         or (schemaname = 'storage' and tablename = 'objects' and policyname like 'emotions_%')
    `);
    assert.equal(
      policyNames.rows.some(row => /emotions_anon_(upload|update|delete|select|insert)/.test(row.policyname)),
      false,
      'legacy permissive policies must be removed',
    );

    await setIdentity(db, 'anon');
    assert.deepEqual(
      (await db.query<{ id: string }>('select id from public.emotions order by id')).rows.map(row => row.id),
      [activeId],
      'anonymous public reads include active emotions only',
    );
    assert.equal((await db.query<{ name: string }>(
      `select name from storage.objects where bucket_id='emotions'`,
    )).rows[0].name, 'public.jpg', 'anonymous users can read public emotion media');
    await assert.rejects(db.query(
      `insert into public.emotions(name) values ('anonymous write')`,
    ));
    await assert.rejects(db.query(
      `insert into storage.objects(bucket_id, name) values ('emotions', 'anonymous.jpg')`,
    ));
    await assert.rejects(db.query(
      `delete from storage.objects where bucket_id='emotions'`,
    ));
    await db.exec('reset role');

    await setIdentity(db, 'authenticated', customerId);
    await assert.rejects(db.query(
      `insert into public.emotions(name) values ('customer write')`,
    ));
    await assert.rejects(db.query(
      `update public.emotions set name='customer update' where id='${activeId}'`,
    ));
    await assert.rejects(db.query(`delete from public.emotions where id='${activeId}'`));
    await assert.rejects(db.query(
      `insert into storage.objects(bucket_id, name) values ('emotions', 'customer.jpg')`,
    ));
    await assert.rejects(db.query(
      `update storage.objects set name='customer-update.jpg' where bucket_id='emotions'`,
    ));
    await assert.rejects(db.query(`delete from storage.objects where bucket_id='emotions'`));
    await db.exec('reset role');

    await setIdentity(db, 'authenticated', adminId);
    const inserted = await db.query<{ id: string }>(
      `insert into public.emotions(name) values ('admin write') returning id`,
    );
    await db.query(`update public.emotions set name='admin update' where id=$1`, [inserted.rows[0].id]);
    await db.query(`delete from public.emotions where id=$1`, [inserted.rows[0].id]);
    await db.query(
      `insert into storage.objects(bucket_id, name) values ('emotions', 'admin.jpg')`,
    );
    await db.query(
      `update storage.objects set name='admin-update.jpg' where name='admin.jpg'`,
    );
    await db.query(`delete from storage.objects where name='admin-update.jpg'`);
    await db.exec('reset role');
  } finally {
    await db.close();
  }
});

test('emotions SQL fails closed for writes when the verified admin helper is absent', async () => {
  const db = await createDatabase(false);
  try {
    await db.exec(`
      insert into public.emotions(id, name, is_active) values ('${activeId}', 'Active emotion', true);
      insert into storage.objects(bucket_id, name) values ('emotions', 'public.jpg');
    `);
    await setIdentity(db, 'anon');
    assert.equal((await db.query('select id from public.emotions')).rows.length, 1);
    assert.equal((await db.query('select name from storage.objects')).rows.length, 1);
    await assert.rejects(db.query(`insert into public.emotions(name) values ('denied')`));
    await assert.rejects(db.query(
      `insert into storage.objects(bucket_id, name) values ('emotions', 'denied.jpg')`,
    ));
    await db.exec('reset role');

    await db.exec(`set role authenticated;`);
    await assert.rejects(db.query(`insert into public.emotions(name) values ('denied')`));
    await assert.rejects(db.query(
      `insert into storage.objects(bucket_id, name) values ('emotions', 'denied.jpg')`,
    ));
    await db.exec('reset role');
  } finally {
    await db.close();
  }
});
