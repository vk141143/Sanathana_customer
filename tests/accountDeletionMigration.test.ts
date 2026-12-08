import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migration = readFileSync(
  'supabase/migrations/202612150001_phase1_security_account_deletion.sql',
  'utf8',
);

const schema = `
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.role() RETURNS text
  LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.role', true) $$;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY,
  email text,
  email_confirmed_at timestamptz
);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY,
  title text,
  body text,
  target_type text,
  target_user_ids uuid[],
  sent_at timestamptz,
  created_at timestamptz
);
CREATE TABLE public.support_tickets (
  id uuid PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL,
  status text NOT NULL,
  admin_reply text,
  user_name text NOT NULL,
  user_email text NOT NULL,
  user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE POLICY "anon full access notifications" ON public.notifications
  FOR ALL TO anon USING (true) WITH CHECK (true);
CREATE POLICY "anon full access support_tickets" ON public.support_tickets
  FOR ALL TO anon USING (true) WITH CHECK (true);
CREATE POLICY "authenticated notification preview" ON public.notifications
  FOR SELECT TO authenticated USING (true);
GRANT ALL ON public.notifications, public.support_tickets TO anon, authenticated;
GRANT SELECT (user_email) ON public.support_tickets TO anon;

CREATE TABLE public.users (id uuid PRIMARY KEY, firebase_uid text UNIQUE, email text, full_name text);
CREATE TABLE public.user_device_tokens (user_id uuid);
CREATE TABLE public.sessions (user_id uuid);
CREATE TABLE public.sadhana_practice_log (user_id text);
CREATE TABLE public.sadhana_progress (user_id text, firebase_uid text);
CREATE TABLE public.customer_streak_milestones (firebase_uid text);
CREATE TABLE public.sadhana_journeys (firebase_uid text);
CREATE TABLE public.spiritual_journey_events (firebase_uid text);
CREATE TABLE public.spiritual_milestone_awards (firebase_uid text);
CREATE TABLE public.spiritual_reflections (firebase_uid text);
CREATE TABLE public.user_meditation_reflections (firebase_uid text);
CREATE TABLE public.user_meditation_sessions (firebase_uid text);
CREATE TABLE public.user_meditation_preferences (firebase_uid text);
CREATE TABLE public.chant_identities (id uuid PRIMARY KEY, firebase_uid text);
CREATE TABLE public.chant_sessions (user_id uuid);
CREATE TABLE public.user_chant_favourites (user_id uuid);
CREATE TABLE public.chant_daily_stats (user_id uuid);
CREATE TABLE public.chant_admin_bindings (admin_id uuid, firebase_uid text);
CREATE TABLE public.customer_sadhana_practice_sessions (customer_id uuid, firebase_uid text);
CREATE TABLE public.sadhana_milestones (user_id uuid);
CREATE TABLE public.admin_users (id uuid PRIMARY KEY, email text, is_active boolean NOT NULL DEFAULT true);
CREATE TABLE public.admin_audit (admin_id uuid REFERENCES public.admin_users(id));
CREATE TABLE public.pravachana_uploads (
  owner_id uuid NOT NULL REFERENCES auth.users(id),
  storage_key text,
  staging_key text
);
CREATE TABLE public.pravachanas (created_by uuid, updated_by uuid);
CREATE TABLE public.auth_otps (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  otp_hash text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE SCHEMA sadhana_xp;
CREATE TABLE sadhana_xp.accounts (customer_id uuid PRIMARY KEY);
`;

const profileId = 'fa70b7bb-593a-4a2d-b1ef-c1c84cb6434c';
const authUserId = profileId;
const otherProfileId = 'bb3e2886-2037-42d9-98ad-8e760daef818';
const notificationId = 'b00e490c-5f6e-4e8c-89c9-510f37c4d620';
const chantIdentityId = '3ea66590-5c66-45a6-a129-10d7be253f56';
const adminId = 'caa5da48-273a-4f4c-9cbd-0dc556bf6aae';

async function createMediaGuardDb(mediaTableDefinition: string | null = `CREATE TABLE public.pravachana_uploads (
  owner_id uuid NOT NULL REFERENCES auth.users(id),
  storage_key text,
  staging_key text
);`): Promise<PGlite> {
  let testSchema = schema.replace(
    `CREATE TABLE public.pravachana_uploads (
  owner_id uuid NOT NULL REFERENCES auth.users(id),
  storage_key text,
  staging_key text
);`,
    mediaTableDefinition ?? '',
  );
  testSchema = testSchema.replace(
    'CREATE SCHEMA sadhana_xp;\nCREATE TABLE sadhana_xp.accounts (customer_id uuid PRIMARY KEY);',
    '',
  );
  const db = new PGlite();
  await db.exec(testSchema);
  await db.query(
    'INSERT INTO auth.users (id,email,email_confirmed_at) VALUES ($1,$2,now()),($3,$4,now())',
    [profileId, 'customer@example.test', otherProfileId, 'other@example.test'],
  );
  await db.exec(migration);
  await db.exec("SET request.jwt.claim.role = 'service_role'");
  await db.query(
    `INSERT INTO public.users (id,firebase_uid,email,full_name) VALUES
      ($1,'firebase-customer','customer@example.test','Customer'),
      ($2,'firebase-other','other@example.test','Other')`,
    [profileId, otherProfileId],
  );
  return db;
}

test('database cleanup is transactional and scoped to the verified customer', async () => {
  const db = new PGlite();
  try {
    await db.exec(schema);
    await db.query(
      'INSERT INTO auth.users (id,email,email_confirmed_at) VALUES ($1,$2,now()),($3,$4,now())',
      [profileId, 'customer@example.test', otherProfileId, 'other@example.test'],
    );
    await db.query(
      `INSERT INTO public.support_tickets
        (id,title,description,status,admin_reply,user_name,user_email,user_id) VALUES
        ('679239f3-b73f-47dc-9ef6-4b3546ff4103','Sensitive title','Personal ticket description','Closed','Sensitive admin reply','Ticket User','person@example.test',NULL)`,
    );
    await db.exec(migration);
    await db.exec("SET request.jwt.claim.role = 'service_role'");

    const anonymizedTicket = await db.query<{
      title: string;
      description: string;
      status: string;
      admin_reply: string;
      user_name: string;
      user_email: string;
      user_id: string | null;
    }>(
      `SELECT title,description,status,admin_reply,user_name,user_email,user_id
       FROM public.support_tickets
       WHERE id = '679239f3-b73f-47dc-9ef6-4b3546ff4103'`,
    );
    assert.deepEqual(anonymizedTicket.rows[0], {
      title: 'Historical support request (anonymized)',
      description: 'Details removed because ticket ownership could not be verified.',
      status: 'Closed',
      admin_reply: 'Response removed because ticket ownership could not be verified.',
      user_name: 'Former customer',
      user_email: 'deleted-679239f3-b73f-47dc-9ef6-4b3546ff4103@invalid.example',
      user_id: null,
    });

    await db.query(
      `INSERT INTO auth_otps (id,email,otp_hash,expires_at) VALUES
        ('8ae71f2b-7d70-4c9f-b95e-4d61700ba1c1','old@example.test','expired-hash',now()-interval '2 hours'),
        ('4b269439-f344-437d-bfc7-077fc21898d5','recently-expired@example.test','recently-expired-hash',now()-interval '30 minutes'),
        ('92fd442c-81a2-4c9b-a08d-62ac30626617','active@example.test','active-hash',now()+interval '10 minutes')`,
    );
    await db.query('SELECT public.cleanup_expired_otps()');
    const remainingExpiredOtps = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM public.auth_otps
       WHERE otp_hash IN ('expired-hash','recently-expired-hash')`,
    );
    const activeOtp = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM public.auth_otps WHERE otp_hash = 'active-hash'`,
    );
    assert.equal(remainingExpiredOtps.rows[0].count, 0);
    assert.equal(activeOtp.rows[0].count, 1);
    assert.equal(await db.query('SELECT has_function_privilege($1,$2,$3) AS allowed', [
      'anon', 'public.cleanup_expired_otps()', 'EXECUTE',
    ]).then(result => (result.rows[0] as { allowed: boolean }).allowed), false);
    assert.equal(await db.query('SELECT has_function_privilege($1,$2,$3) AS allowed', [
      'service_role', 'public.cleanup_expired_otps()', 'EXECUTE',
    ]).then(result => (result.rows[0] as { allowed: boolean }).allowed), true);
    await db.exec('RESET request.jwt.claim.role');
    await db.query('SELECT public.cleanup_expired_otps()');
    await db.exec("SET request.jwt.claim.role = 'service_role'");

    const access = await db.query<{
      rls_enabled: boolean;
      anon_notifications: boolean;
      anon_tickets: boolean;
      anon_ticket_column: boolean;
      authenticated_notifications: boolean;
      service_notifications: boolean;
      service_tickets: boolean;
      remaining_policies: number;
    }>(`
      SELECT
        (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.notifications'::regclass) AS rls_enabled,
        has_table_privilege('anon', 'public.notifications', 'SELECT') AS anon_notifications,
        has_table_privilege('anon', 'public.support_tickets', 'SELECT') AS anon_tickets,
        has_column_privilege('anon', 'public.support_tickets', 'user_email', 'SELECT') AS anon_ticket_column,
        has_table_privilege('authenticated', 'public.notifications', 'SELECT') AS authenticated_notifications,
        has_table_privilege('service_role', 'public.notifications', 'SELECT') AS service_notifications,
        has_table_privilege('service_role', 'public.support_tickets', 'SELECT') AS service_tickets,
        (SELECT count(*)::int FROM pg_policies
          WHERE schemaname = 'public' AND tablename IN ('notifications', 'support_tickets')) AS remaining_policies
    `);
    assert.equal(access.rows[0].rls_enabled, true);
    assert.equal(access.rows[0].anon_notifications, false);
    assert.equal(access.rows[0].anon_tickets, false);
    assert.equal(access.rows[0].anon_ticket_column, false);
    assert.equal(access.rows[0].authenticated_notifications, false);
    assert.equal(access.rows[0].service_notifications, true);
    assert.equal(access.rows[0].service_tickets, true);
    assert.equal(access.rows[0].remaining_policies, 0);

    await db.query(
      `INSERT INTO public.users (id,firebase_uid,email,full_name) VALUES
        ($1,'firebase-customer','customer@example.test','Customer'),
        ($2,'firebase-other','other@example.test','Other')`,
      [profileId, otherProfileId],
    );
    await db.query(
      "UPDATE public.users SET email = 'spoofed@example.test' WHERE id = $1",
      [profileId],
    );
    const canonicalProfileEmail = await db.query<{ email: string }>(
      'SELECT email FROM public.users WHERE id = $1',
      [profileId],
    );
    assert.equal(canonicalProfileEmail.rows[0].email, 'customer@example.test');
    await db.query(
      "UPDATE auth.users SET email = 'other-updated@example.test' WHERE id = $1",
      [otherProfileId],
    );
    const synchronizedProfileEmail = await db.query<{ email: string }>(
      'SELECT email FROM public.users WHERE id = $1',
      [otherProfileId],
    );
    assert.equal(synchronizedProfileEmail.rows[0].email, 'other-updated@example.test');
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const { rows } = await db.query<{ allowed: boolean }>(
        "SELECT public.consume_customer_rate_limit($1,'device_token_register') AS allowed",
        [profileId],
      );
      assert.equal(rows[0].allowed, true);
    }
    const limitedDevice = await db.query<{ allowed: boolean }>(
      "SELECT public.consume_customer_rate_limit($1,'device_token_register') AS allowed",
      [profileId],
    );
    assert.equal(limitedDevice.rows[0].allowed, false);
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const { rows } = await db.query<{ allowed: boolean }>(
        "SELECT public.consume_customer_rate_limit($1,'support_ticket_create') AS allowed",
        [profileId],
      );
      assert.equal(rows[0].allowed, true);
    }
    const limitedSupport = await db.query<{ allowed: boolean }>(
      "SELECT public.consume_customer_rate_limit($1,'support_ticket_create') AS allowed",
      [profileId],
    );
    assert.equal(limitedSupport.rows[0].allowed, false);
    await db.query('INSERT INTO public.pravachana_uploads (owner_id) VALUES ($1)', [otherProfileId]);
    await db.query(
      `INSERT INTO public.user_device_tokens (user_id) VALUES ($1),($2)`,
      [profileId, otherProfileId],
    );
    await db.query(
      `INSERT INTO public.sessions (user_id) VALUES ($1),($2)`,
      [profileId, otherProfileId],
    );
    await db.query(
      `INSERT INTO public.notifications (id,target_type,target_user_ids) VALUES
        ($1,'individual',ARRAY[$2::uuid,$3::uuid,$4::uuid])`,
      [notificationId, profileId, authUserId, otherProfileId],
    );
    await db.query(
      `INSERT INTO public.support_tickets
        (id,title,description,status,admin_reply,user_name,user_email,user_id) VALUES
        ('18cfe6bd-c85f-4217-9136-d1fdd661c091','Customer ticket','Details','Open',NULL,'Customer','customer@example.test',$1),
        ('63e2a36d-e77f-4eac-a667-a3b75b10e300','Other ticket','Details','Open',NULL,'Other','customer@example.test',$2)`,
      [profileId, otherProfileId],
    );
    await db.query(
      'INSERT INTO public.sadhana_practice_log (user_id) VALUES ($1),($2)',
      [profileId, 'firebase-customer'],
    );
    await db.query(
      `INSERT INTO public.sadhana_practice_log (user_id) VALUES ($1),($2)`,
      [otherProfileId, 'firebase-other'],
    );
    await db.query(
      `INSERT INTO public.sadhana_progress (user_id,firebase_uid) VALUES
        ($1,NULL),
        ('firebase-customer','firebase-customer'),
        ($2,'firebase-other'),
        ($2,'firebase-customer')`,
      [profileId, otherProfileId],
    );
    await db.query(
      `INSERT INTO public.customer_sadhana_practice_sessions (customer_id,firebase_uid) VALUES
        ($1,'firebase-customer'),($2,'firebase-other')`,
      [profileId, otherProfileId],
    );
    await db.query(
      `INSERT INTO public.chant_identities (id,firebase_uid) VALUES
        ($1,'firebase-customer'),('91d5bede-5676-4d7b-8f4e-c0f3db9169df','firebase-other')`,
      [chantIdentityId],
    );
    await db.query(
      `INSERT INTO public.chant_sessions (user_id) VALUES ($1),('91d5bede-5676-4d7b-8f4e-c0f3db9169df')`,
      [chantIdentityId],
    );
    await db.query(
      'INSERT INTO public.admin_users (id,email) VALUES ($1,$2)',
      [adminId, 'other-admin@example.test'],
    );
    await db.query('INSERT INTO public.admin_audit (admin_id) VALUES ($1)', [adminId]);
    await db.query(
      'INSERT INTO public.chant_admin_bindings (admin_id,firebase_uid) VALUES ($1,$2)',
      [adminId, 'legacy-admin-firebase'],
    );
    await db.query('INSERT INTO sadhana_xp.accounts (customer_id) VALUES ($1)', [otherProfileId]);

    await assert.rejects(db.query(
      `      SELECT * FROM public.begin_customer_deletion($1,$2)`,
      [otherProfileId, otherProfileId],
    ), (error: unknown) => error instanceof Error && error.message.includes('managed media'));
    await db.query('DELETE FROM public.pravachana_uploads WHERE owner_id = $1', [otherProfileId]);

    const afterRollback = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.user_device_tokens WHERE user_id = $1',
      [otherProfileId],
    );
    assert.equal(afterRollback.rows[0].count, 1);
    const rolledBackJobs = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.customer_deletion_jobs',
    );
    assert.equal(rolledBackJobs.rows[0].count, 0);

    await assert.rejects(db.query(
      'SELECT * FROM public.begin_customer_deletion($1,$2)',
      [otherProfileId, otherProfileId],
    ), (error: unknown) => error instanceof Error
      && error.message.includes('XP schema is incomplete'));
    const retainedXp = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM sadhana_xp.accounts WHERE customer_id = $1',
      [otherProfileId],
    );
    assert.equal(retainedXp.rows[0].count, 1);
    await db.exec('DROP SCHEMA sadhana_xp CASCADE');

    await db.exec(`
      CREATE TABLE public.deletion_blocker (profile_id uuid REFERENCES public.users(id));
      INSERT INTO public.deletion_blocker VALUES ('${profileId}');
    `);
    await assert.rejects(db.query(
      'SELECT * FROM public.begin_customer_deletion($1,$2)',
      [profileId, authUserId],
    ), (error: unknown) => error instanceof Error && error.message.includes('foreign key'));
    const afterProfileRollback = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.user_device_tokens WHERE user_id = $1',
      [profileId],
    );
    assert.equal(afterProfileRollback.rows[0].count, 1);
    const rolledBackProfileJobs = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.customer_deletion_jobs',
    );
    assert.equal(rolledBackProfileJobs.rows[0].count, 0);
    await db.exec('DROP TABLE public.deletion_blocker');

    await db.query('UPDATE public.admin_users SET email = $1 WHERE id = $2', [
      'customer@example.test',
      adminId,
    ]);
    await assert.rejects(
      db.query(
        "UPDATE auth.users SET email = 'admin-bypass@example.test' WHERE id = $1",
        [profileId],
      ),
      (error: unknown) => error instanceof Error
        && error.message.includes('Active administrator email changes require audited offboarding'),
    );
    await assert.rejects(db.query(
      'SELECT * FROM public.begin_customer_deletion($1,$2)',
      [profileId, authUserId],
    ), (error: unknown) => error instanceof Error && error.message.includes('Administrator accounts'));
    await db.query('UPDATE public.admin_users SET is_active = false WHERE id = $1', [adminId]);
    await db.query(
      "UPDATE auth.users SET email = 'customer-updated@example.test' WHERE id = $1",
      [profileId],
    );
    const updatedProfileEmail = await db.query<{ email: string }>(
      'SELECT email FROM public.users WHERE id = $1',
      [profileId],
    );
    assert.equal(updatedProfileEmail.rows[0].email, 'customer-updated@example.test');

    const xpLedgerId = 'c504a144-1283-466e-a6d2-539a122e26a6';
    const otherXpLedgerId = 'b4692225-6440-4442-92e9-6da4d32a674a';
    const xpEvidenceId = 'f951d9be-d49f-4505-9d6d-234714d40c0e';
    await db.exec(`
      CREATE SCHEMA sadhana_xp;
      CREATE TABLE sadhana_xp.configurations (id uuid PRIMARY KEY);
      CREATE TABLE sadhana_xp.admin_audit (id uuid PRIMARY KEY);
      CREATE TABLE sadhana_xp.accounts (customer_id uuid PRIMARY KEY REFERENCES public.users(id));
      CREATE TABLE sadhana_xp.evidence (
        id uuid PRIMARY KEY, customer_id uuid NOT NULL REFERENCES public.users(id)
      );
      CREATE TABLE sadhana_xp.ledger (
        id uuid PRIMARY KEY, customer_id uuid NOT NULL REFERENCES public.users(id),
        evidence_id uuid REFERENCES sadhana_xp.evidence(id),
        adjustment_of uuid REFERENCES sadhana_xp.ledger(id)
      );
      CREATE TABLE sadhana_xp.requests (
        customer_id uuid REFERENCES public.users(id),
        evidence_id uuid REFERENCES sadhana_xp.evidence(id),
        ledger_id uuid REFERENCES sadhana_xp.ledger(id)
      );
      CREATE TABLE sadhana_xp.attempts (customer_id uuid REFERENCES public.users(id));
      CREATE TABLE sadhana_xp.reading_claims (
        customer_id uuid REFERENCES public.users(id),
        ledger_id uuid REFERENCES sadhana_xp.ledger(id)
      );
      CREATE TABLE sadhana_xp.daily (customer_id uuid REFERENCES public.users(id));
      CREATE TABLE sadhana_xp.unlocks (customer_id uuid REFERENCES public.users(id));
      CREATE TABLE sadhana_xp.completions (
        evidence_id uuid REFERENCES sadhana_xp.evidence(id),
        customer_id uuid REFERENCES public.users(id)
      );
      CREATE TABLE sadhana_xp.reconciliations (customer_id uuid REFERENCES public.users(id));
      CREATE FUNCTION sadhana_xp.immutable() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog AS $$
        BEGIN
          IF TG_OP = 'DELETE'
             AND current_setting('app.harived_account_deletion', true) = 'on'
             AND auth.role() = 'service_role' THEN
            RETURN OLD;
          END IF;
          RAISE EXCEPTION 'XP audit records are append-only';
        END
        $$;
      DO $$
      DECLARE table_name text;
      BEGIN
        FOREACH table_name IN ARRAY ARRAY[
          'accounts','evidence','ledger','requests','attempts','reading_claims',
          'daily','unlocks','completions','reconciliations'
        ] LOOP
          EXECUTE format(
            'CREATE TRIGGER immutable_delete BEFORE DELETE ON sadhana_xp.%I
             FOR EACH ROW EXECUTE FUNCTION sadhana_xp.immutable()',
            table_name
          );
        END LOOP;
      END;
      $$;
      INSERT INTO sadhana_xp.configurations VALUES ('05fdfe48-4bb0-4b79-8828-471fbe0ad47c');
      INSERT INTO sadhana_xp.admin_audit VALUES ('be90159c-8a34-4c21-b123-f4b03817fc50');
      INSERT INTO sadhana_xp.accounts VALUES ('${profileId}'),('${otherProfileId}');
      INSERT INTO sadhana_xp.evidence VALUES ('${xpEvidenceId}','${profileId}');
      INSERT INTO sadhana_xp.ledger VALUES
        ('${xpLedgerId}','${profileId}','${xpEvidenceId}',NULL),
        ('${otherXpLedgerId}','${otherProfileId}',NULL,'${xpLedgerId}');
      INSERT INTO sadhana_xp.requests VALUES ('${profileId}','${xpEvidenceId}','${xpLedgerId}');
      INSERT INTO sadhana_xp.attempts VALUES ('${profileId}');
      INSERT INTO sadhana_xp.reading_claims VALUES ('${profileId}','${xpLedgerId}');
      INSERT INTO sadhana_xp.daily VALUES ('${profileId}');
      INSERT INTO sadhana_xp.unlocks VALUES ('${profileId}');
      INSERT INTO sadhana_xp.completions VALUES ('${xpEvidenceId}','${profileId}');
      INSERT INTO sadhana_xp.reconciliations VALUES ('${profileId}');
    `);
    await assert.rejects(db.query(
      'SELECT * FROM public.begin_customer_deletion($1,$2)',
      [profileId, authUserId],
    ), (error: unknown) => error instanceof Error && error.message.includes('referenced by another account'));
    const xpRollback = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.customer_deletion_jobs',
    );
    assert.equal(xpRollback.rows[0].count, 0);
    await db.exec(`
      SELECT set_config('app.harived_account_deletion', 'on', true);
      DELETE FROM sadhana_xp.ledger WHERE id = '${otherXpLedgerId}';
      SELECT set_config('app.harived_account_deletion', 'off', true);
    `);

    const result = await db.query<{ job_id: string }>(
      'SELECT job_id FROM public.begin_customer_deletion($1,$2)',
      [profileId, authUserId],
    );
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].job_id.length > 0, true);
    const retry = await db.query<{ job_id: string }>(
      'SELECT job_id FROM public.begin_customer_deletion($1,$2)',
      [profileId, authUserId],
    );
    assert.equal(retry.rows[0].job_id, result.rows[0].job_id);

    const remainingUser = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.users WHERE id = $1',
      [profileId],
    );
    assert.equal(remainingUser.rows[0].count, 0);
    const remainingTokens = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.user_device_tokens',
    );
    assert.equal(remainingTokens.rows[0].count, 1);
    const notification = await db.query<{ target_user_ids: string[] }>(
      'SELECT target_user_ids FROM public.notifications WHERE id = $1',
      [notificationId],
    );
    assert.deepEqual(notification.rows[0].target_user_ids, [otherProfileId]);
    const remainingTickets = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.support_tickets',
    );
    assert.equal(remainingTickets.rows[0].count, 2);
    const retainedOtherCustomerTicket = await db.query<{ user_id: string; user_email: string }>(
      `SELECT user_id,user_email FROM public.support_tickets
       WHERE id = '63e2a36d-e77f-4eac-a667-a3b75b10e300'`,
    );
    assert.deepEqual(retainedOtherCustomerTicket.rows[0], {
      user_id: otherProfileId,
      user_email: 'customer@example.test',
    });
    const remainingPractices = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.customer_sadhana_practice_sessions',
    );
    assert.equal(remainingPractices.rows[0].count, 1);
    const remainingChants = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.chant_sessions',
    );
    assert.equal(remainingChants.rows[0].count, 1);
    const remainingSadhanaProgress = await db.query<{ user_id: string; firebase_uid: string | null }>(
      'SELECT user_id,firebase_uid FROM public.sadhana_progress ORDER BY user_id,firebase_uid',
    );
    assert.deepEqual(remainingSadhanaProgress.rows, [
      { user_id: otherProfileId, firebase_uid: 'firebase-customer' },
      { user_id: otherProfileId, firebase_uid: 'firebase-other' },
    ]);
    const remainingPracticeLog = await db.query<{ user_id: string }>(
      'SELECT user_id FROM public.sadhana_practice_log ORDER BY user_id',
    );
    assert.deepEqual(remainingPracticeLog.rows, [
      { user_id: otherProfileId },
      { user_id: 'firebase-other' },
    ]);
    for (const tableName of [
      'accounts', 'evidence', 'ledger', 'requests', 'attempts',
      'reading_claims', 'daily', 'unlocks', 'completions', 'reconciliations',
    ]) {
      const removedXpRows = await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM sadhana_xp.${tableName} WHERE customer_id = $1`,
        [profileId],
      );
      assert.equal(removedXpRows.rows[0].count, 0, `${tableName} customer rows should be erased`);
    }
    const remainingOtherXp = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM sadhana_xp.accounts WHERE customer_id = $1',
      [otherProfileId],
    );
    assert.equal(remainingOtherXp.rows[0].count, 1);
    const retainedXpAudit = await db.query<{ configurations: number; audit: number }>(
      `SELECT
        (SELECT count(*)::int FROM sadhana_xp.configurations) AS configurations,
        (SELECT count(*)::int FROM sadhana_xp.admin_audit) AS audit`,
    );
    assert.deepEqual(retainedXpAudit.rows[0], { configurations: 1, audit: 1 });
    const admin = await db.query<{ is_active: boolean }>(
      'SELECT is_active FROM public.admin_users WHERE id = $1',
      [adminId],
    );
    assert.equal(admin.rows[0].is_active, false);
    const retainedAdminAudit = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.admin_audit WHERE admin_id = $1',
      [adminId],
    );
    assert.equal(retainedAdminAudit.rows[0].count, 1);
    const removedAdminBinding = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.chant_admin_bindings WHERE admin_id = $1',
      [adminId],
    );
    assert.equal(removedAdminBinding.rows[0].count, 1);

    await db.query('SELECT public.record_customer_deletion_attempt($1,$2)', [
      result.rows[0].job_id,
      'ProviderUnavailable',
    ]);
    const recordedAttempt = await db.query<{ attempt_count: number; last_error_code: string }>(
      'SELECT attempt_count,last_error_code FROM public.customer_deletion_jobs WHERE id = $1',
      [result.rows[0].job_id],
    );
    assert.equal(recordedAttempt.rows[0].attempt_count, 1);
    assert.equal(recordedAttempt.rows[0].last_error_code, 'ProviderUnavailable');
    await db.query('SELECT public.finish_customer_deletion($1)', [result.rows[0].job_id]);
    const jobsAfterFinish = await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.customer_deletion_jobs',
    );
    assert.equal(jobsAfterFinish.rows[0].count, 0);
  } finally {
    await db.close();
  }
});

test('account deletion fails closed when managed-media ownership relation is missing', async () => {
  const db = await createMediaGuardDb(null);
  try {
    await assert.rejects(
      db.query('SELECT * FROM public.begin_customer_deletion($1,$2)', [profileId, authUserId]),
      (error: unknown) => error instanceof Error
        && error.message.includes('Managed-media ownership relation public.pravachana_uploads is required'),
    );
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.customer_deletion_jobs',
      )).rows[0].count,
      0,
    );
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.users WHERE id = $1',
        [profileId],
      )).rows[0].count,
      1,
    );
  } finally {
    await db.close();
  }
});

test('account deletion fails closed when managed-media table has no recognized owner field', async () => {
  const db = await createMediaGuardDb(
    'CREATE TABLE public.pravachana_uploads (storage_key text, staging_key text);',
  );
  try {
    await assert.rejects(
      db.query('SELECT * FROM public.begin_customer_deletion($1,$2)', [profileId, authUserId]),
      (error: unknown) => error instanceof Error
        && error.message.includes('Managed-media ownership relation has no supported owner identity column'),
    );
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.customer_deletion_jobs',
      )).rows[0].count,
      0,
    );
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.users WHERE id = $1',
        [profileId],
      )).rows[0].count,
      1,
    );
  } finally {
    await db.close();
  }
});

test('matching managed media blocks deletion before a job is created', async () => {
  const db = await createMediaGuardDb();
  try {
    await db.query(
      'INSERT INTO public.pravachana_uploads (owner_id,storage_key,staging_key) VALUES ($1,$2,$3)',
      [profileId, 'managed/customer.mp4', 'staging/customer.mp4'],
    );
    await assert.rejects(
      db.query('SELECT * FROM public.begin_customer_deletion($1,$2)', [profileId, authUserId]),
      (error: unknown) => error instanceof Error && error.message.includes('managed media'),
    );
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.customer_deletion_jobs',
      )).rows[0].count,
      0,
    );
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.pravachana_uploads WHERE owner_id = $1',
        [profileId],
      )).rows[0].count,
      1,
    );
  } finally {
    await db.close();
  }
});

test('another customer’s managed media does not block target deletion or get deleted', async () => {
  const db = await createMediaGuardDb();
  try {
    await db.query(
      'INSERT INTO public.pravachana_uploads (owner_id,storage_key,staging_key) VALUES ($1,$2,$3)',
      [otherProfileId, 'managed/other.mp4', 'staging/other.mp4'],
    );
    const result = await db.query<{ job_id: string }>(
      'SELECT job_id FROM public.begin_customer_deletion($1,$2)',
      [profileId, authUserId],
    );
    assert.equal(result.rows.length, 1);
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.users WHERE id = $1',
        [profileId],
      )).rows[0].count,
      0,
    );
    assert.deepEqual(
      (await db.query<{ owner_id: string; storage_key: string; staging_key: string }>(
        'SELECT owner_id,storage_key,staging_key FROM public.pravachana_uploads',
      )).rows,
      [{
        owner_id: otherProfileId,
        storage_key: 'managed/other.mp4',
        staging_key: 'staging/other.mp4',
      }],
    );
  } finally {
    await db.close();
  }
});

test('UUID-typed Sadhana owner columns remove verified UUID and legacy mappings only', async () => {
  const uuidSchema = schema
    .replace(
      'CREATE TABLE public.sadhana_practice_log (user_id text);',
      'CREATE TABLE public.sadhana_practice_log (user_id uuid, firebase_uid text);',
    )
    .replace(
      'CREATE TABLE public.sadhana_progress (user_id text, firebase_uid text);',
      'CREATE TABLE public.sadhana_progress (user_id uuid, firebase_uid text);',
    )
    .replace(
      'CREATE SCHEMA sadhana_xp;\nCREATE TABLE sadhana_xp.accounts (customer_id uuid PRIMARY KEY);',
      '',
    );
  const db = new PGlite();
  try {
    await db.exec(uuidSchema);
    await db.query(
      'INSERT INTO auth.users (id,email,email_confirmed_at) VALUES ($1,$2,now()),($3,$4,now())',
      [profileId, 'customer@example.test', otherProfileId, 'other@example.test'],
    );
    await db.exec(migration);
    await db.exec("SET request.jwt.claim.role = 'service_role'");
    await db.query(
      `INSERT INTO public.users (id,firebase_uid,email,full_name) VALUES
        ($1,'firebase-customer','customer@example.test','Customer'),
        ($2,'firebase-other','other@example.test','Other')`,
      [profileId, otherProfileId],
    );
    await db.query(
      `INSERT INTO public.sadhana_progress (user_id,firebase_uid) VALUES
        ($1,'firebase-customer'),
        (NULL,'firebase-customer'),
        ($2,'firebase-other'),
        ($2,'firebase-customer')`,
      [profileId, otherProfileId],
    );
    await db.query(
      `INSERT INTO public.sadhana_practice_log (user_id,firebase_uid) VALUES
        ($1,'firebase-customer'),
        (NULL,'firebase-customer'),
        ($2,'firebase-other'),
        ($2,'firebase-customer')`,
      [profileId, otherProfileId],
    );

    await db.query('SELECT * FROM public.begin_customer_deletion($1,$2)', [profileId, authUserId]);

    const remainingProgress = await db.query<{ user_id: string | null; firebase_uid: string }>(
      'SELECT user_id,firebase_uid FROM public.sadhana_progress ORDER BY firebase_uid,user_id',
    );
    assert.deepEqual(remainingProgress.rows, [
      { user_id: otherProfileId, firebase_uid: 'firebase-customer' },
      { user_id: otherProfileId, firebase_uid: 'firebase-other' },
    ]);
    const remainingPractice = await db.query<{ user_id: string | null; firebase_uid: string }>(
      'SELECT user_id,firebase_uid FROM public.sadhana_practice_log ORDER BY firebase_uid,user_id',
    );
    assert.deepEqual(remainingPractice.rows, [
      { user_id: otherProfileId, firebase_uid: 'firebase-customer' },
      { user_id: otherProfileId, firebase_uid: 'firebase-other' },
    ]);
  } finally {
    await db.close();
  }
});

test('verified Auth-only deletion is idempotent and preserves unmapped and other-customer data', async () => {
  const profilelessSchema = schema.replace(
    'CREATE SCHEMA sadhana_xp;\nCREATE TABLE sadhana_xp.accounts (customer_id uuid PRIMARY KEY);',
    '',
  );
  const db = new PGlite();
  try {
    await db.exec(profilelessSchema);
    await db.query(
      'INSERT INTO auth.users (id,email,email_confirmed_at) VALUES ($1,$2,now()),($3,$4,now()),($5,$6,now())',
      [
        profileId,
        'profileless@example.test',
        otherProfileId,
        'other@example.test',
        adminId,
        'admin@example.test',
      ],
    );
    await db.exec(migration);
    await db.exec("SET request.jwt.claim.role = 'service_role'");
    await db.query(
      'INSERT INTO public.users (id,firebase_uid,email,full_name) VALUES ($1,$2,$3,$4)',
      [otherProfileId, 'firebase-other', 'other@example.test', 'Other'],
    );
    await db.query(
      'INSERT INTO public.admin_users (id,email) VALUES ($1,$2)',
      [adminId, 'admin@example.test'],
    );
    await db.exec(`
      CREATE SCHEMA sadhana_xp;
      CREATE TABLE sadhana_xp.accounts (customer_id uuid);
      CREATE TABLE sadhana_xp.evidence (customer_id uuid);
      CREATE TABLE sadhana_xp.ledger (id uuid, customer_id uuid, adjustment_of uuid);
      CREATE TABLE sadhana_xp.requests (customer_id uuid);
      CREATE TABLE sadhana_xp.attempts (customer_id uuid);
      CREATE TABLE sadhana_xp.reading_claims (customer_id uuid);
      CREATE TABLE sadhana_xp.daily (customer_id uuid);
      CREATE TABLE sadhana_xp.unlocks (customer_id uuid);
      CREATE TABLE sadhana_xp.completions (customer_id uuid);
      CREATE TABLE sadhana_xp.reconciliations (customer_id uuid);
    `);
    for (const tableName of [
      'accounts', 'evidence', 'ledger', 'requests', 'attempts',
      'reading_claims', 'daily', 'unlocks', 'completions', 'reconciliations',
    ]) {
      await db.query(
        `INSERT INTO sadhana_xp.${tableName} (customer_id) VALUES ($1),($2)`,
        [profileId, otherProfileId],
      );
    }

    await assert.rejects(
      db.query('SELECT * FROM public.begin_customer_deletion($1,$2)', [null, adminId]),
      (error: unknown) => error instanceof Error
        && error.message.includes('Administrator accounts require a separate audited offboarding process'),
    );
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.customer_deletion_jobs',
      )).rows[0].count,
      0,
      'active administrators without a profile must not get a deletion job',
    );

    await db.query(
      'INSERT INTO public.user_device_tokens (user_id) VALUES ($1),($2),($3)',
      [profileId, otherProfileId, adminId],
    );
    await db.query(
      'INSERT INTO public.sessions (user_id) VALUES ($1),($2),($3)',
      [profileId, otherProfileId, adminId],
    );
    await db.query(
      `INSERT INTO public.notifications (id,target_type,target_user_ids) VALUES
        ('b22d8496-6e63-48f4-a3e9-971f1a8b22a9','individual',ARRAY[$1::uuid,$2::uuid])`,
      [profileId, otherProfileId],
    );
    await db.query(
      `INSERT INTO public.support_tickets
        (id,title,description,status,user_name,user_email,user_id) VALUES
        ('1d98fe06-e798-4242-a223-c66c36bac988','Other customer ticket','Keep','Open','Other','profileless@example.test',$1),
        ('8e85dc29-7c65-4201-af80-6371d71029e1','Unowned historical ticket','Keep','Open','Former','profileless@example.test',NULL)`,
      [otherProfileId],
    );
    await db.query(
      'INSERT INTO public.sadhana_practice_log (user_id) VALUES ($1),($2),($3)',
      [profileId, otherProfileId, 'unmapped-firebase-uid'],
    );
    await db.query(
      `INSERT INTO public.sadhana_progress (user_id,firebase_uid) VALUES
        ($1,NULL),($2,'firebase-other'),($2,'unmapped-firebase-uid'),
        ('unmapped-firebase-uid','unmapped-firebase-uid')`,
      [profileId, otherProfileId],
    );
    await db.query(
      `INSERT INTO public.customer_sadhana_practice_sessions (customer_id,firebase_uid) VALUES
        ($1,'unmapped-firebase-uid'),($2,'firebase-other'),(NULL,'unmapped-firebase-uid')`,
      [profileId, otherProfileId],
    );
    await db.query(
      "INSERT INTO public.sadhana_journeys (firebase_uid) VALUES ('unmapped-firebase-uid')",
    );
    await db.query(
      `INSERT INTO public.chant_identities (id,firebase_uid) VALUES
        ('90e33e63-f43a-4aeb-8891-9c2fdf79f570','unmapped-firebase-uid')`,
    );
    await db.query(
      "INSERT INTO public.chant_sessions (user_id) VALUES ('90e33e63-f43a-4aeb-8891-9c2fdf79f570')",
    );

    const first = await db.query<{
      job_id: string;
      profile_id: string | null;
      auth_user_id: string;
      legacy_firebase_uid: string | null;
    }>(
      'SELECT * FROM public.begin_customer_deletion($1,$2)',
      [null, profileId],
    );
    assert.equal(first.rows.length, 1);
    assert.equal(first.rows[0].profile_id, null);
    assert.equal(first.rows[0].auth_user_id, profileId);
    assert.equal(first.rows[0].legacy_firebase_uid, null);
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.users WHERE id = $1',
        [profileId],
      )).rows[0].count,
      0,
      'profileless deletion must not create a placeholder profile',
    );

    const retry = await db.query<{
      job_id: string;
      profile_id: string | null;
      auth_user_id: string;
    }>(
      'SELECT * FROM public.begin_customer_deletion($1,$2)',
      [null, profileId],
    );
    assert.deepEqual(retry.rows[0], {
      job_id: first.rows[0].job_id,
      profile_id: null,
      auth_user_id: profileId,
      legacy_firebase_uid: null,
    });
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.customer_deletion_jobs',
      )).rows[0].count,
      1,
    );

    const remainingTokens = await db.query<{ user_id: string }>(
      'SELECT user_id FROM public.user_device_tokens ORDER BY user_id',
    );
    assert.deepEqual(remainingTokens.rows, [
      { user_id: otherProfileId },
      { user_id: adminId },
    ]);
    const remainingSessions = await db.query<{ user_id: string }>(
      'SELECT user_id FROM public.sessions ORDER BY user_id',
    );
    assert.deepEqual(remainingSessions.rows, [
      { user_id: otherProfileId },
      { user_id: adminId },
    ]);
    const notification = await db.query<{ target_user_ids: string[] }>(
      `SELECT target_user_ids FROM public.notifications
       WHERE id = 'b22d8496-6e63-48f4-a3e9-971f1a8b22a9'`,
    );
    assert.deepEqual(notification.rows[0].target_user_ids, [otherProfileId]);
    const retainedTickets = await db.query<{ id: string; user_id: string | null }>(
      'SELECT id,user_id FROM public.support_tickets ORDER BY id',
    );
    assert.deepEqual(retainedTickets.rows, [
      { id: '1d98fe06-e798-4242-a223-c66c36bac988', user_id: otherProfileId },
      { id: '8e85dc29-7c65-4201-af80-6371d71029e1', user_id: null },
    ]);
    const remainingPracticeLog = await db.query<{ user_id: string }>(
      'SELECT user_id FROM public.sadhana_practice_log ORDER BY user_id',
    );
    assert.deepEqual(remainingPracticeLog.rows, [
      { user_id: otherProfileId },
      { user_id: 'unmapped-firebase-uid' },
    ]);
    const remainingProgress = await db.query<{ user_id: string; firebase_uid: string | null }>(
      'SELECT user_id,firebase_uid FROM public.sadhana_progress ORDER BY user_id,firebase_uid',
    );
    assert.deepEqual(remainingProgress.rows, [
      { user_id: otherProfileId, firebase_uid: 'firebase-other' },
      { user_id: otherProfileId, firebase_uid: 'unmapped-firebase-uid' },
      { user_id: 'unmapped-firebase-uid', firebase_uid: 'unmapped-firebase-uid' },
    ]);
    assert.equal(
      (await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM public.customer_sadhana_practice_sessions
         WHERE customer_id = $1 OR firebase_uid = 'unmapped-firebase-uid'`,
        [otherProfileId],
      )).rows[0].count,
      2,
    );
    assert.equal(
      (await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM public.sadhana_journeys
         WHERE firebase_uid = 'unmapped-firebase-uid'`,
      )).rows[0].count,
      1,
    );
    assert.equal(
      (await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM public.chant_sessions
         WHERE user_id = '90e33e63-f43a-4aeb-8891-9c2fdf79f570'`,
      )).rows[0].count,
      1,
    );
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.users WHERE id = $1',
        [otherProfileId],
      )).rows[0].count,
      1,
    );
    for (const tableName of [
      'accounts', 'evidence', 'ledger', 'requests', 'attempts',
      'reading_claims', 'daily', 'unlocks', 'completions', 'reconciliations',
    ]) {
      assert.equal(
        (await db.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM sadhana_xp.${tableName} WHERE customer_id = $1`,
          [profileId],
        )).rows[0].count,
        0,
        `${tableName} rows keyed to the verified Auth UUID should be removed`,
      );
      assert.equal(
        (await db.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM sadhana_xp.${tableName} WHERE customer_id = $1`,
          [otherProfileId],
        )).rows[0].count,
        1,
        `${tableName} rows owned by another customer should be retained`,
      );
    }

    await db.query('SELECT public.record_customer_deletion_attempt($1,$2)', [
      first.rows[0].job_id,
      'ProviderUnavailable',
    ]);
    const recordedFailure = await db.query<{ attempt_count: number; last_error_code: string }>(
      'SELECT attempt_count,last_error_code FROM public.customer_deletion_jobs WHERE id = $1',
      [first.rows[0].job_id],
    );
    assert.deepEqual(recordedFailure.rows[0], {
      attempt_count: 1,
      last_error_code: 'ProviderUnavailable',
    });
    await db.query('DELETE FROM auth.users WHERE id = $1', [profileId]);
    await db.query('SELECT public.finish_customer_deletion($1)', [first.rows[0].job_id]);
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.customer_deletion_jobs',
      )).rows[0].count,
      0,
    );
    assert.equal(
      (await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM auth.users WHERE id = $1',
        [otherProfileId],
      )).rows[0].count,
      1,
    );
  } finally {
    await db.close();
  }
});
