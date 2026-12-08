# ACCOUNT_DELETION_PRE_EXECUTION_CHECKLIST.md

## Before running ACCOUNT_DELETION_FINAL_SAFE.sql

Run every inspection query in a **read-only transaction** in the Supabase SQL editor.
Do not proceed if any check returns an unexpected result — investigate first.

---

## CRITICAL: Run GRATITUDE_FINAL_SAFE.sql first

`begin_customer_deletion` inspects `customer_sadhana_practice_sessions` at runtime
for the `customer_id` column. If that column does not exist, the deletion RPC will
fail for all customers. Run the Gratitude script and verify it before this one.

---

## 1. Support ticket inspection — DO THIS BEFORE RUNNING THE SCRIPT

**Why:** The original `account_deletion_setup.sql` anonymized all tickets with
`user_id IS NULL`. This script does NOT do that. You must inspect first.

```sql
-- How many tickets exist total?
SELECT count(*) AS total_tickets FROM public.support_tickets;

-- Does user_id column already exist?
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'support_tickets'
  AND column_name = 'user_id';

-- If user_id exists: how many tickets have no owner?
SELECT count(*) AS unowned_tickets
FROM public.support_tickets
WHERE user_id IS NULL;

-- If user_id does NOT exist yet: how many tickets exist (all are unowned)?
SELECT count(*) AS all_tickets_currently_unowned FROM public.support_tickets;

-- Can any unowned tickets be mapped to a current user by email?
-- (Run only if user_email column exists and you want to attempt mapping)
SELECT st.id, st.user_email, st.created_at, u.id AS matched_user_id
FROM public.support_tickets AS st
JOIN public.users AS u ON lower(u.email) = lower(st.user_email)
WHERE st.user_id IS NULL
LIMIT 50;
```

**Decision tree:**
- If unowned tickets exist AND can be mapped by email: consider manually setting
  `user_id` before running the script, so those tickets are preserved for the
  customer and deleted on account deletion.
- If unowned tickets exist AND cannot be mapped: they will remain with `user_id IS NULL`
  after the script runs. They will NOT be deleted on account deletion (no FK match).
  Decide separately whether to anonymize or retain them.
- The script will HALT if `user_id` already has non-null rows — this is a safety
  guard requiring manual review.

---

## 2. Inspect existing notifications and support_tickets policies

**Why:** The script drops ALL policies on both tables. You need to know what
currently exists before it is removed.

```sql
SELECT tablename, policyname, cmd, roles, permissive, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('notifications', 'support_tickets')
ORDER BY tablename, policyname;
```

**What to look for:**
- Any policy granting `authenticated` direct SELECT on `notifications` or
  `support_tickets` — these will be dropped. Confirm no frontend code reads
  these tables directly (see access path trace below).
- Any admin-facing policy — confirm the admin panel uses the service client,
  not the authenticated client.

**Traced access paths (verified from source):**
- `notifications`: read only via `customer-notification-feed` Edge Function
  (service client). No frontend direct access.
- `support_tickets`: read/write only via `support-tickets` Edge Function
  (service client). No frontend direct access.
- Both Edge Functions use `createServiceClient()` which uses `SUPABASE_SERVICE_ROLE_KEY`.
  RLS policies are bypassed by the service role regardless.

---

## 3. Verify the customer_deletion_jobs column name

**Why:** The original `account_deletion_setup.sql` used `legacy_firebase_uid` as
the column name. The actual migration 202612150001 uses `firebase_uid`. This
script uses `firebase_uid` to match the actual migration. Confirm which is
deployed if the table already exists.

```sql
-- If customer_deletion_jobs already exists, check its columns:
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'customer_deletion_jobs'
ORDER BY ordinal_position;
```

**If the table already exists with `legacy_firebase_uid`:** The script's
`CREATE TABLE IF NOT EXISTS` will skip creation. The `begin_customer_deletion`
RPC will reference `j.firebase_uid` which won't exist. Do not run until resolved.

**If the table does not exist:** The script creates it with `firebase_uid`. Correct.

---

## 4. Verify begin_customer_deletion signature if it already exists

**Why:** The actual migration creates the function twice — first a 4-argument
version, then drops it and creates the 2-argument version. If a previous partial
run left the 4-argument version, the Edge Function call will fail.

```sql
SELECT pg_get_function_arguments(oid) AS arguments,
       pg_get_function_result(oid) AS returns
FROM pg_proc
WHERE proname = 'begin_customer_deletion'
  AND pronamespace = 'public'::regnamespace;
```

**Expected after running this script:** exactly one row with
`p_user_id uuid, p_auth_user_id uuid`.

**If a 4-argument version exists:** It must be dropped before or the Edge Function
will call the wrong overload. Add:
```sql
DROP FUNCTION IF EXISTS public.begin_customer_deletion(uuid, uuid, text, text);
```

---

## 5. Verify storage / managed media ownership column

**Why:** `begin_customer_deletion` checks `pravachana_uploads` for managed media.
If the ownership column name is not `owner_id`, `user_id`, or `firebase_uid`,
the guard will fail with error code 55000.

```sql
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'pravachana_uploads'
  AND column_name IN ('owner_id', 'user_id', 'firebase_uid');
-- Expected: at least 1 row (owner_id based on dbschema.md).
-- If 0 rows: the managed media guard will block all deletions.
```

---

## 6. Verify XP schema before running

**Why:** `erase_customer_xp` requires all 10 XP tables to exist. If any are
missing, it raises ERRCODE 55000 and blocks account deletion entirely.

```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'sadhana_xp'
  AND table_name IN (
    'accounts','evidence','ledger','requests','attempts',
    'reading_claims','daily','unlocks','completions','reconciliations'
  )
ORDER BY table_name;
-- Expected: 10 rows. If fewer, account deletion will be blocked for all users.
-- If sadhana_xp schema does not exist at all, erase_customer_xp returns early
-- (safe — the DO $$ guard skips the immutable patch too).
```

---

## 7. Verify XP cross-account ledger references

**Why:** `erase_customer_xp` blocks deletion if any XP ledger entry for the
customer is referenced by another customer's adjustment. This is a data integrity
guard, not a bug. Check if any such references exist.

```sql
-- Only run if sadhana_xp schema exists
SELECT count(*) AS cross_account_references
FROM sadhana_xp.ledger AS original
JOIN sadhana_xp.ledger AS dependent ON dependent.adjustment_of = original.id
WHERE original.customer_id <> dependent.customer_id;
-- Expected: 0. If non-zero, those customers cannot be deleted until resolved.
```

---

## 8. Verify FK dependencies before deletion

**Why:** `begin_customer_deletion` deletes `public.users WHERE id = v_customer_id`.
This cascades to all tables with FK ON DELETE CASCADE. Verify no unexpected
tables have FKs to public.users that are not handled by the RPC.

```sql
SELECT
  tc.table_name AS dependent_table,
  kcu.column_name AS fk_column,
  rc.delete_rule
FROM information_schema.table_constraints AS tc
JOIN information_schema.key_column_usage AS kcu
  ON tc.constraint_name = kcu.constraint_name
  AND tc.table_schema = kcu.table_schema
JOIN information_schema.referential_constraints AS rc
  ON tc.constraint_name = rc.constraint_name
JOIN information_schema.table_constraints AS ccu
  ON rc.unique_constraint_name = ccu.constraint_name
WHERE tc.constraint_type = 'FOREIGN KEY'
  AND ccu.table_schema = 'public'
  AND ccu.table_name = 'users'
  AND tc.table_schema = 'public'
ORDER BY tc.table_name;
-- Review each dependent table. CASCADE means rows are auto-deleted.
-- RESTRICT means deletion will fail if rows exist (like pravachana_uploads).
-- SET NULL means the FK column is nulled (like pravachanas.created_by).
```

---

## 9. Verify auth_otps table exists (for cleanup_expired_otps)

```sql
SELECT to_regclass('public.auth_otps') AS auth_otps_exists;
-- If NULL: cleanup_expired_otps will fail at runtime when called by the scheduler.
-- The function is still created safely — it will error only when invoked.
```

---

## 10. Confirm no active deletion jobs before running

```sql
-- Only if customer_deletion_jobs already exists
SELECT count(*) AS pending_jobs FROM public.customer_deletion_jobs;
-- If non-zero: pending jobs exist from a previous partial deletion attempt.
-- The reconcile-account-deletions Edge Function should process these first.
```

---

## 11. Transaction safety note

The script is split into three `BEGIN/COMMIT` blocks matching the actual migration
structure. Each block is independently atomic. If block 2 (XP functions) fails,
block 1 (support tickets, email sync, rate limits, deletion jobs) is already
committed. Re-running is safe due to `CREATE OR REPLACE` and `IF NOT EXISTS` guards,
but verify the state after any failure before re-running.

---

## Summary of destructive operations in ACCOUNT_DELETION_FINAL_SAFE.sql

| Operation | Reversible | Risk |
|---|---|---|
| `ADD COLUMN user_id` to support_tickets | Yes (drop column) | None — additive |
| `ADD CONSTRAINT ... NOT VALID` then `VALIDATE` | Yes (drop constraint) | Low — validates existing nulls are accepted |
| `DROP POLICY` (all on notifications + support_tickets) | Yes (recreate) | Medium — removes authenticated access; safe because Edge Functions use service client |
| `REVOKE ALL ON notifications, support_tickets FROM authenticated` | Yes (re-grant) | Medium — same as above |
| `CREATE TABLE customer_deletion_jobs` | Yes (drop table) | None — new table |
| `sadhana_xp.immutable()` patch | Yes (restore original body) | Low — narrows the append-only exception; does not change XP calculation |
| `erase_customer_xp` + trigger | Yes (drop function/trigger) | High at runtime — irreversibly deletes XP data when account deletion is triggered. Protected by service_role-only execution. |
| `begin_customer_deletion` RPC | Yes (drop function) | High at runtime — irreversibly deletes customer data. Protected by: service_role-only, managed media guard, active admin guard, recent-auth check in Edge Function. |
| Support ticket anonymization | **NOT IN THIS SCRIPT** | N/A — removed; run checklist item 1 first |
