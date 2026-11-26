import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { createFirebaseVerifier } from '../server/sadhanaXp/auth';
import { createSourceAdapter } from '../server/sadhanaXp/adapters';
import { createXpService } from '../server/sadhanaXp/service';
import { LEVELS, BASE_XP, XP_MULTIPLIERS } from '../src/services/sadhana/progressConfig';

// ── shared DB bootstrap ───────────────────────────────────────────────────────

async function buildDb() {
  const db = new PGlite();
  const a = randomUUID(), b = randomUUID(), admin = randomUUID();
  const identity = randomUUID(), japa = randomUUID(), meditation = randomUUID();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql as $$select null::uuid$$;
    create table users(id uuid primary key,firebase_uid text unique not null);
    create table admin_users(id uuid primary key,email text,role text,is_active boolean);
    create table sadhana_practices(id uuid primary key,category text,is_active boolean,archived_at timestamptz);
    create table user_meditation_sessions(id uuid primary key,firebase_uid text,status text,
      completed_at timestamptz,planned_duration_seconds integer,elapsed_duration_seconds integer,
      xp_awarded integer,sadhana_synced boolean);
    create table chant_identities(id uuid primary key,firebase_uid text unique);
    create table chant_sessions(id uuid primary key,user_id uuid,status text,
      completed_at timestamptz,target_count integer,current_count integer);
    create table scriptures(id uuid primary key,status text);
    create table chapters(id uuid primary key,scripture_id uuid,status text,sloka_count integer);
    create table slokas(id uuid primary key,chapter_id uuid,status text);
    create table sadhana_progress(
      id uuid primary key default gen_random_uuid(),
      user_id uuid references auth.users(id),
      firebase_uid text references users(firebase_uid),
      current_xp integer default 0,total_xp integer default 0,
      level_number smallint default 1,highest_level smallint default 1,
      level_name text default 'Temple Entrance',
      today_date date,
      today_meditation_done boolean default false,today_japa_done boolean default false,
      today_mantra_done boolean default false,today_gratitude_done boolean default false,
      completion_percentage smallint default 0,today_completion_percentage smallint default 0,
      today_perfect_day boolean default false,today_xp integer default 0,
      current_streak integer default 0,longest_streak integer default 0,
      last_completed_date date,updated_at timestamptz);
    grant usage on schema public to anon,authenticated,service_role;
  `);
  await db.query("insert into users values($1,'firebase-A'),($2,'firebase-B')", [a, b]);
  await db.query("insert into admin_users values($1,'admin@example.invalid','super_admin',true)", [admin]);
  await db.query("insert into chant_identities values($1,'firebase-A')", [identity]);
  await db.query("insert into sadhana_practices values($1,'japa',true,null),($2,'meditation',true,null)", [japa, meditation]);
  await db.exec(await readFile(new URL('../supabase/migrations/202611170001_customer_xp.sql', import.meta.url), 'utf8'));
  // Load only the CREATE FUNCTION part of the production setup (Part 1 only — no SELECT statements)
  await db.exec(await readFile(new URL('../supabase/migrations/202612030001_xp_production_setup.sql', import.meta.url), 'utf8'));
  const cfg = {
    weights: { meditation: 35, japa: 35, mantra: 20, gratitude: 10 },
    completionThreshold: 60, averageWindowDays: 30, minimumXp: 1,
    rules: Object.fromEntries(['meditation','japa','mantra','gratitude','scripture_reading'].map(cat => [cat, {
      active: cat === 'meditation' || cat === 'japa',
      amount: BASE_XP[cat as keyof typeof BASE_XP] ?? 0,
      maxPerDay: 1, repeatPolicy: 'never',
      minimumRatio: cat === 'mantra' ? 0.8 : 1,
      verifierVersion: 'test',
    }])),
    levels: LEVELS.map(l => ({ level: l.level, name: l.name, requiredXp: l.xpRequired, multiplier: XP_MULTIPLIERS[l.level], consistencyDays: 0, averagePercent: 0 })),
    achievements: [],
  };
  await db.query("insert into sadhana_xp.configurations(document,effective_at,created_by,status,published_by,published_at) values($1,now()-interval '1 day',$2,'published',$2,now())", [cfg, admin]);
  await db.exec('update sadhana_xp.control set awards_enabled=true');
  const scalar = async (sql: string, args: unknown[] = []) =>
    Object.values((await db.query(sql, args)).rows[0] as Record<string, unknown>)[0];
  const award = (uid: string, cat: 'japa' | 'meditation', src: string, key: string) =>
    scalar('select finalize_customer_sadhana_xp($1,$2,$3,$4,$5,$6,$7,$7,$8,$9)', [
      uid, cat === 'japa' ? 'chant_session' : 'meditation_session', src,
      cat === 'japa' ? japa : meditation, cat,
      cat === 'japa' ? 'repetitions' : 'duration',
      cat === 'japa' ? 108 : 300, 'test', key,
    ]);
  return { db, scalar, award, a, b, admin, identity, japa, meditation };
}

// ── 1. Firebase auth ──────────────────────────────────────────────────────────

test('Firebase verifier: missing token, mismatched sub, forged XP field all rejected', async () => {
  const verify = createFirebaseVerifier('sanatana-test', async (_t, revoked) => {
    assert.equal(revoked, true);
    return { uid: 'firebase-A', sub: 'firebase-A', aud: 'sanatana-test', iss: 'https://securetoken.google.com/sanatana-test' };
  });
  await assert.rejects(verify(undefined), /AUTH_REQUIRED/);
  assert.equal((await verify('Bearer token')).uid, 'firebase-A');
  await assert.rejects(
    createFirebaseVerifier('sanatana-test', async () => ({ uid: 'A', sub: 'B', aud: 'sanatana-test', iss: '' }))('Bearer x'),
    /AUTH_INVALID/,
  );
  const svc = createXpService({ verify, source: async () => { throw new Error('must not read'); }, repository: {} as never });
  await assert.rejects(svc.submit('Bearer token', { category: 'japa', sourceId: randomUUID(), idempotencyKey: randomUUID(), xp: 9999 }), /INVALID_REQUEST/);
  let owner = '';
  const read = createXpService({ verify, source: async () => { throw 0; }, repository: { summary: async (uid: string) => { owner = uid; return { available: false }; } } as never });
  await read.summary('Bearer token');
  assert.equal(owner, 'firebase-A');
});

// ── 2. Source adapter rejections ─────────────────────────────────────────────

test('source adapter: mantra/gratitude/scripture blocked; foreign owner; incomplete sessions rejected', async () => {
  const id = randomUUID(), practice = randomUUID();
  let row: Record<string, unknown> = {
    id, firebase_uid: 'firebase-A', status: 'completed', completed_at: '2026-11-17T10:00:00Z',
    chant_id: practice, practice_id: practice,
    current_count: 108, target_count: 108,
    elapsed_duration_seconds: 300, planned_duration_seconds: 300,
    xp_awarded: 0, sadhana_synced: false,
  };
  const appr = { verifierVersion: 'test', catalogAuditReference: 'test', identityAuditReference: 'test', reconciliationReference: 'test', cutover: '2026-11-16T00:00:00Z', practiceMappings: { [practice]: practice } };
  const src = createSourceAdapter({ owned: async () => row as never, practice: async () => true }, { japa: appr, meditation: appr, mantra: appr, gratitude: appr });
  const req = (cat: string) => ({ category: cat, sourceId: id, idempotencyKey: randomUUID() } as never);
  assert.equal((await src('firebase-A', req('japa'))).measured, 108);
  assert.equal((await src('firebase-A', req('meditation'))).measured, 300);
  for (const cat of ['mantra', 'gratitude']) await assert.rejects(src('firebase-A', req(cat)), /SOURCE_EVIDENCE_UNAVAILABLE/);
  await assert.rejects(src('firebase-A', req('scripture_reading')), /READING_VERIFIER_UNAVAILABLE/);
  await assert.rejects(src('firebase-B', req('japa')), /SOURCE_NOT_FOUND/);
  row = { ...row, current_count: 107, elapsed_duration_seconds: 299 };
  for (const cat of ['japa', 'meditation']) await assert.rejects(src('firebase-A', req(cat)), /SOURCE_INCOMPLETE/);
  row = { ...row, elapsed_duration_seconds: 300, xp_awarded: 10 };
  await assert.rejects(src('firebase-A', req('meditation')), /LEGACY_REWARD_UNRECONCILED/);
});

// ── 3. Auto-init new customer ─────────────────────────────────────────────────

test('auto-init: new customer gets zero balance; second call returns existing; legacy XP blocks init', async t => {
  const { db, scalar, b } = await buildDb();
  try {
    await t.test('new customer initializes with zero balance', async () => {
      const r = await scalar("select initialize_new_sadhana_xp_customer('firebase-B','Asia/Kolkata')");
      assert.equal(r, 'initialized');
      assert.equal(await scalar('select balance from sadhana_xp.accounts where customer_id=$1', [b]), 0);
      assert.equal(await scalar("select count(*)::int from sadhana_xp.ledger where customer_id=$1 and kind='opening'", [b]), 1);
    });
    await t.test('second call is idempotent', async () => {
      assert.equal(await scalar("select initialize_new_sadhana_xp_customer('firebase-B','Asia/Kolkata')"), 'existing');
      assert.equal(await scalar("select count(*)::int from sadhana_xp.ledger where customer_id=$1 and kind='opening'", [b]), 1);
    });
    await t.test('customer with legacy XP > 0 is blocked', async () => {
      await db.query("insert into sadhana_progress(firebase_uid,total_xp,level_number) values('firebase-A',50,1)");
      await assert.rejects(scalar("select initialize_new_sadhana_xp_customer('firebase-A','Asia/Kolkata')"), /LEGACY_XP_REQUIRES_RECONCILIATION/);
    });
  } finally { await db.close(); }
});

// ── 4. One award per activity per day ────────────────────────────────────────

test('each activity awards XP once per day; duplicate requests are idempotent', async t => {
  const { db, scalar, award, a, identity } = await buildDb();
  try {
    await db.query("insert into sadhana_xp.accounts(customer_id,timezone,history_start,reconciliation_reference,balance,created_at) values($1,'Asia/Kolkata',current_date,'test',0,now()-interval '1 day')", [a]);
    await t.test('japa awards XP once; same idempotency key replays with xpAwarded=0 after maxPerDay', async () => {
      const src = randomUUID(), key = randomUUID();
      await db.query("insert into chant_sessions values($1,$2,'completed',now(),108,108)", [src, identity]);
      const r1 = await award('firebase-A', 'japa', src, key) as Record<string, unknown>;
      assert.equal(r1.xpAwarded, 10);
      // Second source same day: maxPerDay=1 means xpAwarded=0
      const src2 = randomUUID();
      await db.query("insert into chant_sessions values($1,$2,'completed',now(),108,108)", [src2, identity]);
      const r2 = await award('firebase-A', 'japa', src2, randomUUID()) as Record<string, unknown>;
      assert.equal(r2.xpAwarded, 0);
      assert.equal(await scalar("select count(*)::int from sadhana_xp.ledger where customer_id=$1 and kind='award'", [a]), 2);
    });
    await t.test('meditation awards XP once', async () => {
      const src = randomUUID();
      await db.query("insert into user_meditation_sessions values($1,'firebase-A','completed',now(),300,300,0,false)", [src]);
      const r = await award('firebase-A', 'meditation', src, randomUUID()) as Record<string, unknown>;
      assert.equal(r.xpAwarded, 10);
    });
    await t.test('same idempotency key replays without new ledger row', async () => {
      const src = randomUUID(), key = randomUUID();
      await db.query("insert into chant_sessions values($1,$2,'completed',now(),108,108)", [src, identity]);
      const before = await scalar("select count(*)::int from sadhana_xp.ledger where customer_id=$1 and kind='award'", [a]) as number;
      await award('firebase-A', 'japa', src, key);
      await award('firebase-A', 'japa', src, key); // same key — replay, no new row
      assert.equal(await scalar("select count(*)::int from sadhana_xp.ledger where customer_id=$1 and kind='award'", [a]), before + 1);
    });
  } finally { await db.close(); }
});

// ── 5. XP calculation uses level multiplier ──────────────────────────────────

test('XP = max(1, round(base * multiplier)): level 2 japa = round(10 * 0.9) = 9', async t => {
  const { db, scalar, award, a, identity } = await buildDb();
  try {
    // balance=100 puts customer exactly at level 2 (Sacred Garden, multiplier 0.9)
    await db.query("insert into sadhana_xp.accounts(customer_id,timezone,history_start,reconciliation_reference,balance,created_at) values($1,'Asia/Kolkata',current_date,'test',100,now()-interval '1 day')", [a]);
    await t.test('japa at level 2 earns 9 XP', async () => {
      const src = randomUUID();
      await db.query("insert into chant_sessions values($1,$2,'completed',now(),108,108)", [src, identity]);
      const r = await award('firebase-A', 'japa', src, randomUUID()) as Record<string, unknown>;
      assert.equal(r.xpAwarded, 9);
      assert.equal((r.summary as Record<string, unknown>).totalXp, 109);
    });
    await t.test('meditation at level 2 earns 9 XP', async () => {
      const src = randomUUID();
      await db.query("insert into user_meditation_sessions values($1,'firebase-A','completed',now(),300,300,0,false)", [src]);
      const r = await award('firebase-A', 'meditation', src, randomUUID()) as Record<string, unknown>;
      assert.equal(r.xpAwarded, 9);
    });
  } finally { await db.close(); }
});

// ── 6. Daily completion weights ───────────────────────────────────────────────

test('daily weights: japa=35%, meditation=35%, combined=70% marks day complete', async t => {
  const { db, scalar, award, a, identity } = await buildDb();
  try {
    await db.query("insert into sadhana_xp.accounts(customer_id,timezone,history_start,reconciliation_reference,balance,created_at) values($1,'Asia/Kolkata',current_date,'test',0,now()-interval '1 day')", [a]);
    const japaSrc = randomUUID(), medSrc = randomUUID();
    await db.query("insert into chant_sessions values($1,$2,'completed',now(),108,108)", [japaSrc, identity]);
    await db.query("insert into user_meditation_sessions values($1,'firebase-A','completed',now(),300,300,0,false)", [medSrc]);
    await t.test('japa alone = 35%, not complete', async () => {
      const r = await award('firebase-A', 'japa', japaSrc, randomUUID()) as Record<string, Record<string, unknown>>;
      assert.equal(r.summary.daily.completionPercent, 35);
      assert.equal(r.summary.daily.complete, false);
    });
    await t.test('japa + meditation = 70%, day complete', async () => {
      const r = await award('firebase-A', 'meditation', medSrc, randomUUID()) as Record<string, Record<string, unknown>>;
      assert.equal(r.summary.daily.completionPercent, 70);
      assert.equal(r.summary.daily.complete, true);
    });
  } finally { await db.close(); }
});

// ── 7. Level progression ──────────────────────────────────────────────────────

test('balance crossing 100 XP moves customer from Temple Entrance to Sacred Garden', async t => {
  const { db, scalar, award, a, identity } = await buildDb();
  try {
    await db.query("insert into sadhana_xp.accounts(customer_id,timezone,history_start,reconciliation_reference,balance,created_at) values($1,'Asia/Kolkata',current_date,'test',95,now()-interval '1 day')", [a]);
    const src = randomUUID();
    await db.query("insert into chant_sessions values($1,$2,'completed',now(),108,108)", [src, identity]);
    const r = await award('firebase-A', 'japa', src, randomUUID()) as Record<string, Record<string, unknown>>;
    assert.equal(r.summary.totalXp, 105);
    assert.equal(r.summary.level.name, 'Sacred Garden');
    assert.equal(r.summary.level.number, 2);
  } finally { await db.close(); }
});

// ── 8. Two-customer isolation ─────────────────────────────────────────────────

test('two customers have independent balances; neither can affect the other', async t => {
  const { db, scalar, award, a, b, identity } = await buildDb();
  try {
    await db.query("insert into sadhana_xp.accounts(customer_id,timezone,history_start,reconciliation_reference,balance,created_at) values($1,'Asia/Kolkata',current_date,'test',0,now()-interval '1 day'),($2,'Asia/Kolkata',current_date,'test',0,now()-interval '1 day')", [a, b]);
    await t.test('customer A earns XP; customer B balance stays zero', async () => {
      const src = randomUUID();
      await db.query("insert into chant_sessions values($1,$2,'completed',now(),108,108)", [src, identity]);
      await award('firebase-A', 'japa', src, randomUUID());
      assert.equal(await scalar('select balance from sadhana_xp.accounts where customer_id=$1', [a]), 10);
      assert.equal(await scalar('select balance from sadhana_xp.accounts where customer_id=$1', [b]), 0);
    });
    await t.test('customer B cannot claim customer A session', async () => {
      const src = randomUUID();
      await db.query("insert into chant_sessions values($1,$2,'completed',now(),108,108)", [src, identity]);
      await assert.rejects(award('firebase-B', 'japa', src, randomUUID()), /ownership|verified/i);
      assert.equal(await scalar('select balance from sadhana_xp.accounts where customer_id=$1', [b]), 0);
    });
    await t.test('customer B earns own XP independently via meditation', async () => {
      const src = randomUUID();
      await db.query("insert into user_meditation_sessions values($1,'firebase-B','completed',now(),300,300,0,false)", [src]);
      const r = await award('firebase-B', 'meditation', src, randomUUID()) as Record<string, Record<string, unknown>>;
      assert.equal(r.summary.totalXp, 10);
      assert.equal(await scalar('select balance from sadhana_xp.accounts where customer_id=$1', [a]), 10);
    });
  } finally { await db.close(); }
});

// ── 9. Invalid sessions get no XP ────────────────────────────────────────────

test('incomplete sessions and already-rewarded sessions are rejected with zero balance change', async t => {
  const { db, scalar, award, a, identity } = await buildDb();
  try {
    await db.query("insert into sadhana_xp.accounts(customer_id,timezone,history_start,reconciliation_reference,balance,created_at) values($1,'Asia/Kolkata',current_date,'test',0,now()-interval '1 day')", [a]);
    await t.test('chant with current_count < target_count rejected', async () => {
      const src = randomUUID();
      await db.query("insert into chant_sessions values($1,$2,'completed',now(),108,100)", [src, identity]);
      await assert.rejects(award('firebase-A', 'japa', src, randomUUID()), /ownership|incomplete|verified/i);
      assert.equal(await scalar('select balance from sadhana_xp.accounts where customer_id=$1', [a]), 0);
    });
    await t.test('meditation with elapsed < planned rejected', async () => {
      const src = randomUUID();
      await db.query("insert into user_meditation_sessions values($1,'firebase-A','completed',now(),300,200,0,false)", [src]);
      await assert.rejects(award('firebase-A', 'meditation', src, randomUUID()), /ownership|incomplete|verified/i);
      assert.equal(await scalar('select balance from sadhana_xp.accounts where customer_id=$1', [a]), 0);
    });
    await t.test('meditation with xp_awarded > 0 rejected', async () => {
      const src = randomUUID();
      await db.query("insert into user_meditation_sessions values($1,'firebase-A','completed',now(),300,300,5,false)", [src]);
      await assert.rejects(award('firebase-A', 'meditation', src, randomUUID()), /ownership|incomplete|verified|LEGACY/i);
      assert.equal(await scalar('select balance from sadhana_xp.accounts where customer_id=$1', [a]), 0);
    });
  } finally { await db.close(); }
});

// ── 10. Ledger immutability and access control ────────────────────────────────

test('ledger append-only; authenticated role denied; scripture disabled', async t => {
  const { db, scalar, award, a, identity, japa } = await buildDb();
  try {
    await db.query("insert into sadhana_xp.accounts(customer_id,timezone,history_start,reconciliation_reference,balance,created_at) values($1,'Asia/Kolkata',current_date,'test',0,now()-interval '1 day')", [a]);
    const src = randomUUID();
    await db.query("insert into chant_sessions values($1,$2,'completed',now(),108,108)", [src, identity]);
    await award('firebase-A', 'japa', src, randomUUID());
    await t.test('delete from ledger raises append-only', async () => {
      await assert.rejects(db.exec('delete from sadhana_xp.ledger'), /append-only/);
    });
    await t.test('authenticated role cannot read ledger or call summary', async () => {
      await db.exec('set role authenticated');
      await assert.rejects(db.exec('select * from sadhana_xp.ledger'), /permission denied/);
      await assert.rejects(db.exec("select read_customer_xp_summary('firebase-A')"), /permission denied/);
      await db.exec('reset role');
    });
    await t.test('scripture_reading rejected at finalizer', async () => {
      await assert.rejects(
        scalar('select finalize_customer_sadhana_xp($1,$2,$3,$4,$5,$6,$7,$7,$8,$9)', [
          'firebase-A', 'sadhana_session', randomUUID(), japa,
          'scripture_reading', 'reading', 1, 'test', randomUUID(),
        ]),
        /verifier unavailable/i,
      );
    });
  } finally { await db.close(); }
});

// ── 11. Summary reports correct totals ───────────────────────────────────────

test('read_customer_xp_summary returns correct totals and daily flags after awards', async t => {
  const { db, scalar, award, a, identity } = await buildDb();
  try {
    await db.query("insert into sadhana_xp.accounts(customer_id,timezone,history_start,reconciliation_reference,balance,created_at) values($1,'Asia/Kolkata',current_date,'test',0,now()-interval '1 day')", [a]);
    const japaSrc = randomUUID(), medSrc = randomUUID();
    await db.query("insert into chant_sessions values($1,$2,'completed',now(),108,108)", [japaSrc, identity]);
    await db.query("insert into user_meditation_sessions values($1,'firebase-A','completed',now(),300,300,0,false)", [medSrc]);
    await award('firebase-A', 'japa', japaSrc, randomUUID());
    await award('firebase-A', 'meditation', medSrc, randomUUID());
    const s = await scalar("select read_customer_xp_summary('firebase-A')") as Record<string, unknown>;
    assert.equal(s.available, true);
    assert.equal(s.totalXp, 20);
    assert.equal((s.daily as Record<string, unknown>).japa, true);
    assert.equal((s.daily as Record<string, unknown>).meditation, true);
    assert.equal((s.daily as Record<string, unknown>).completionPercent, 70);
    assert.equal((s.daily as Record<string, unknown>).complete, true);
    assert.equal((s.level as Record<string, unknown>).number, 1);
    assert.equal((s.level as Record<string, unknown>).name, 'Temple Entrance');
  } finally { await db.close(); }
});
