import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('proposed Sadhana session migration scopes rows to Firebase JWT subject and preserves existing progress', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
      $$;
      create table public.users(id uuid primary key, firebase_uid text not null unique);
      create table public.sadhana_practices(
        id uuid primary key, category text not null, is_active boolean not null, archived_at timestamptz
      );
      create table public.sadhana_progress(user_id text primary key, current_xp integer not null);
      insert into public.users values
        ('00000000-0000-4000-8000-000000000001', 'firebase-a'),
        ('00000000-0000-4000-8000-000000000002', 'firebase-b');
      insert into public.sadhana_practices values
        ('10000000-0000-4000-8000-000000000001', 'japa', true, null),
        ('10000000-0000-4000-8000-000000000002', 'mantra', true, null),
        ('10000000-0000-4000-8000-000000000003', 'gratitude', true, null),
        ('10000000-0000-4000-8000-000000000004', 'scripture_reading', true, null),
        ('10000000-0000-4000-8000-000000000005', 'japa', false, null),
        ('10000000-0000-4000-8000-000000000006', 'japa', true, now());
      insert into public.sadhana_progress values ('legacy-user', 75);
      grant usage on schema public, auth to anon, authenticated, service_role;
    `);
    await db.exec(await readFile(
      new URL('../supabase/migrations/202611080001_customer_sadhana_practice_sessions.sql', import.meta.url),
      'utf8',
    ));

    const uid = 'firebase-a';
    await db.exec(`select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', false); set role authenticated;`);
    const japaId = '10000000-0000-4000-8000-000000000001';
    const japa = (await db.query<{ id: string }>(
      `insert into customer_sadhana_practice_sessions(firebase_uid,practice_id,category,client_session_key)
       values($1,$2,'japa',gen_random_uuid()) returning id`,
      [uid, japaId],
    )).rows[0];
    await db.query(
      `update customer_sadhana_practice_sessions
       set repetition_count=108,mala_count=1 where id=$1`,
      [japa.id],
    );
    const mantraId = '10000000-0000-4000-8000-000000000002';
    await db.query(
      `insert into customer_sadhana_practice_sessions(firebase_uid,practice_id,category,audio_completed,client_session_key)
       values($1,$2,'mantra',true,gen_random_uuid())`,
      [uid, mantraId],
    );
    const gratitudeId = '10000000-0000-4000-8000-000000000003';
    await db.query(
      `insert into customer_sadhana_practice_sessions(firebase_uid,practice_id,category,submitted_entries,reflection_entries,client_session_key)
       values($1,$2,'gratitude',1,array['A peaceful morning.'],gen_random_uuid())`,
      [uid, gratitudeId],
    );
    const scriptureId = '10000000-0000-4000-8000-000000000004';
    await db.query(
      `insert into customer_sadhana_practice_sessions(firebase_uid,practice_id,category,scripture_reference,reading_progress,client_session_key)
       values($1,$2,'scripture_reading','{"chapter_id":"chapter-2"}','{"verse_number":14}',gen_random_uuid())`,
      [uid, scriptureId],
    );

    const visible = await db.query<{ practice_id: string }>(
      'select practice_id from customer_sadhana_practice_sessions order by practice_id',
    );
    assert.equal(visible.rows.length, 4);
    assert.deepEqual(visible.rows.map(row => row.practice_id), [japaId, mantraId, gratitudeId, scriptureId].sort());
    await assert.rejects(db.query(
      `insert into customer_sadhana_practice_sessions(firebase_uid,practice_id,category,client_session_key)
       values('firebase-b',$1,'japa',gen_random_uuid())`,
      [japaId],
    ));
    await assert.rejects(db.query(
      `insert into customer_sadhana_practice_sessions(firebase_uid,practice_id,category,client_session_key)
       values($1,$2,'japa',gen_random_uuid())`,
      [uid, '10000000-0000-4000-8000-000000000005'],
    ));
    await assert.rejects(db.query(
      `insert into customer_sadhana_practice_sessions(firebase_uid,practice_id,category,client_session_key)
       values($1,$2,'mantra',gen_random_uuid())`,
      [uid, japaId],
    ));
    await assert.rejects(db.query(
      'update customer_sadhana_practice_sessions set practice_id=$1 where id=$2',
      [mantraId, japa.id],
    ));
    await db.exec('reset role');
    assert.equal((await db.query<{ current_xp: number }>(
      `select current_xp from public.sadhana_progress where user_id='legacy-user'`,
    )).rows[0].current_xp, 75);

    await db.exec(`select set_config('request.jwt.claims', '{"sub":"firebase-b","role":"authenticated"}', false); set role authenticated;`);
    assert.equal((await db.query('select * from customer_sadhana_practice_sessions')).rows.length, 0);
    assert.equal((await db.query(
      `update customer_sadhana_practice_sessions set repetition_count=1 where id=$1 returning id`,
      [japa.id],
    )).rows.length, 0);
    await db.exec('reset role');
  } finally {
    await db.close();
  }
});
