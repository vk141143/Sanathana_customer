# Database Execution Guide

## Overview

Two SQL files were generated. This guide tells you exactly when and how to run each one.

---

## Files

| File | Purpose |
|---|---|
| `gratitude_setup.sql` | Ensures `customer_sadhana_practice_sessions` has the `customer_id` column and correct dual-identity RLS policies required by the Gratitude service layer. |
| `account_deletion_setup.sql` | Creates `customer_deletion_jobs`, all deletion RPCs, rate-limit table, email-sync triggers, and RLS lockdown for notifications/support_tickets. |

---

## Prerequisites

Before running either file, confirm these migrations have been applied in order:

1. `supabase/migrations/20240101_xp_system.sql`
2. `supabase/migrations/20240102_xp_system_fix.sql`
3. `supabase/migrations/202507200001_custom_auth.sql`
4. `supabase/migrations/202610180001_chant.sql`
5. `supabase/migrations/202610180002_chant_analytics.sql`
6. `supabase/migrations/202611080001_customer_sadhana_practice_sessions.sql`
7. `supabase/migrations/202611170001_customer_xp.sql`
8. `supabase/migrations/202612010001_xp_customer_activation.sql`
9. `supabase/migrations/202612030001_xp_production_setup.sql`
10. `supabase/migrations/202612100001_spiritual_growth_system.sql`
11. `supabase/migrations/202612110001_spiritual_growth_corrections.sql`
12. `supabase/migrations/202612120001_streak_engine.sql`
13. `supabase/migrations/202612130001_customer_activity_identity.sql`

---

## Execution Order

### Step 1 — Check whether migrations are already applied

Run these queries in the Supabase SQL editor before executing anything:

```sql
-- Check if customer_id column already exists on practice sessions
SELECT column_name, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'customer_sadhana_practice_sessions'
  AND column_name IN ('customer_id', 'firebase_uid');

-- Check if customer_deletion_jobs already exists
SELECT to_regclass('public.customer_deletion_jobs') IS NOT NULL AS deletion_jobs_exist;

-- Check if begin_customer_deletion RPC exists
SELECT routine_name FROM information_schema.routines
WHERE routine_schema = 'public' AND routine_name = 'begin_customer_deletion';
```

**If `customer_id` column already exists** → migration `202612130001` was applied. `gratitude_setup.sql` will still run safely (all steps are idempotent).

**If `customer_deletion_jobs` already exists** → migration `202612150001` was applied. `account_deletion_setup.sql` will still run safely (uses `CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`).

---

### Step 2 — Run `gratitude_setup.sql`

```
Supabase Dashboard → SQL Editor → New query → paste gratitude_setup.sql → Run
```

Or via CLI:
```bash
psql "$DATABASE_URL" -f gratitude_setup.sql
```

**Expected result:** `COMMIT` with no errors.

**If you see:** `Migration 202611080001 has not been applied` → run `202611080001_customer_sadhana_practice_sessions.sql` first.

---

### Step 3 — Run `account_deletion_setup.sql`

```
Supabase Dashboard → SQL Editor → New query → paste account_deletion_setup.sql → Run
```

Or via CLI:
```bash
psql "$DATABASE_URL" -f account_deletion_setup.sql
```

**Expected result:** Three `COMMIT` statements with no errors.

**If you see:** `Required tables are missing` → check that all prerequisite migrations listed above have been applied.

---

## Verification Queries

Run these after both files have been applied:

### Gratitude

```sql
-- 1. customer_id column exists and is nullable
SELECT column_name, is_nullable, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'customer_sadhana_practice_sessions'
  AND column_name IN ('customer_id', 'firebase_uid');
-- Expected: customer_id nullable=YES uuid, firebase_uid nullable=YES text

-- 2. Dual-identity RLS policies exist
SELECT policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'customer_sadhana_practice_sessions'
ORDER BY policyname;
-- Expected: 3 policies (select_own, insert_own, update_own)

-- 3. customer_id indexes exist
SELECT indexname FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'customer_sadhana_practice_sessions'
  AND indexname LIKE 'customer_sadhana_customer%';
-- Expected: 3 indexes

-- 4. Active gratitude practice exists (admin data — must be created via admin panel if missing)
SELECT id, name, category, is_active, archived_at
FROM public.sadhana_practices
WHERE category = 'gratitude' AND is_active = true AND archived_at IS NULL;
```

### Account Deletion

```sql
-- 5. customer_deletion_jobs table structure
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'customer_deletion_jobs'
ORDER BY ordinal_position;
-- Expected: id, profile_id, auth_user_id, legacy_firebase_uid, created_at,
--           attempt_count, last_attempted_at, last_error_code

-- 6. Unique index on auth_user_id
SELECT indexname FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'customer_deletion_jobs';
-- Expected: customer_deletion_jobs_auth_user_idx

-- 7. All deletion RPCs exist
SELECT routine_name FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'begin_customer_deletion',
    'finish_customer_deletion',
    'record_customer_deletion_attempt',
    'erase_customer_xp',
    'consume_customer_rate_limit',
    'cleanup_expired_otps'
  )
ORDER BY routine_name;
-- Expected: 6 rows

-- 8. RPCs are NOT accessible to anon or authenticated
SELECT has_function_privilege('anon', 'public.begin_customer_deletion(uuid,uuid)', 'EXECUTE') AS anon_can_delete;
-- Expected: false

-- 9. notifications and support_tickets have RLS with no open policies
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public' AND tablename IN ('notifications', 'support_tickets');
-- Expected: rowsecurity = true for both

SELECT count(*) AS open_policies FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('notifications', 'support_tickets');
-- Expected: 0

-- 10. support_tickets.user_id FK exists
SELECT conname FROM pg_constraint
WHERE conrelid = 'public.support_tickets'::regclass
  AND conname = 'support_tickets_user_id_fkey';
-- Expected: 1 row

-- 11. No pending deletion jobs (fresh setup)
SELECT count(*) FROM public.customer_deletion_jobs;
-- Expected: 0
```

---

## Rollback Considerations

### `gratitude_setup.sql`

- The `customer_id` column addition and FK are additive. Rolling back requires:
  ```sql
  ALTER TABLE public.customer_sadhana_practice_sessions DROP COLUMN IF EXISTS customer_id;
  ```
  This will also drop the FK and indexes automatically.
- The RLS policy replacement is reversible by re-running the original `202611080001` migration policies.
- **Do not roll back if any rows already have `customer_id` set** — you will lose ownership data.

### `account_deletion_setup.sql`

- The `customer_deletion_jobs` table can be dropped if empty:
  ```sql
  DROP TABLE IF EXISTS public.customer_deletion_jobs;
  ```
- The RPCs can be dropped:
  ```sql
  DROP FUNCTION IF EXISTS public.begin_customer_deletion(uuid, uuid);
  DROP FUNCTION IF EXISTS public.finish_customer_deletion(uuid);
  DROP FUNCTION IF EXISTS public.record_customer_deletion_attempt(uuid, text);
  DROP FUNCTION IF EXISTS public.erase_customer_xp(uuid);
  ```
- The email-sync triggers can be dropped:
  ```sql
  DROP TRIGGER IF EXISTS users_sync_verified_auth_email ON public.users;
  DROP TRIGGER IF EXISTS auth_users_prevent_active_admin_email_change ON auth.users;
  DROP TRIGGER IF EXISTS auth_users_sync_customer_email ON auth.users;
  ```
- **Never roll back the notifications/support_tickets RLS lockdown** without replacing it with correct policies. Leaving those tables without RLS exposes all notification targets and ticket content to any authenticated user.

---

## Manual Steps Required (Not in SQL)

1. **Create an active `sadhana_practices` row for `category = 'gratitude'`** via the admin panel if one does not exist. The service layer (`gratitudeExperience.ts`) will throw an error if no active gratitude practice is found.

2. **Deploy the `delete-account` Edge Function** to Supabase if not already deployed:
   ```bash
   supabase functions deploy delete-account
   ```

3. **Deploy the `reconcile-account-deletions` Edge Function** and configure a scheduler (e.g., pg_cron or an external cron) to POST to it with the `ACCOUNT_DELETION_RECOVERY_SECRET` bearer token for retry of pending deletion jobs.

4. **Set environment variables** in Supabase Edge Function settings:
   - `SUPABASE_SERVICE_ROLE_KEY` — required by both Edge Functions
   - `ACCOUNT_DELETION_RECOVERY_SECRET` — required by `reconcile-account-deletions`
   - `FIREBASE_PROJECT_ID` — required for Firebase token verification

5. **OTP cleanup scheduler** (optional but recommended): After enabling `pg_cron`, schedule:
   ```sql
   SELECT cron.schedule('cleanup-expired-auth-otps', '*/15 * * * *',
     'SELECT public.cleanup_expired_otps()');
   ```

---

## Unresolved Risks and Assumptions

1. **`chant_daily_stats` table**: Referenced in `begin_customer_deletion` RPC but absent from `dbschema.md`. The RPC uses `to_regclass()` guards so it will skip deletion safely if the table does not exist. If it does exist, rows are deleted by `user_id`. Verify whether this table exists in your project.

2. **`customer_streak_milestones` table**: Referenced in the legacy 4-argument RPC variant (which is dropped by the migration). The current 2-argument RPC does not delete from this table. If it exists and has rows, they will be orphaned after account deletion. Verify and add a manual DELETE if needed.

3. **`GratitudeExperience.tsx` is intentionally ephemeral**: No database migration will change this. The component explicitly tells users data is session-only. If persistent gratitude history is required in the future, the `gratitudeExperience.ts` service layer is already built for it — it just needs to be wired into the component.

4. **Cloudflare R2 TTS cache**: No user-owned objects. No cleanup needed.

5. **`pravachana_uploads` blocks deletion**: If a customer has uploaded pravachana media, deletion is blocked with HTTP 409. Support must transfer or remove the media before the account can be deleted. This is by design.

6. **`auth_otps` not cleaned up on deletion**: OTPs expire in 10 minutes. The `cleanup_expired_otps()` scheduler handles this. No per-user cleanup is needed.
