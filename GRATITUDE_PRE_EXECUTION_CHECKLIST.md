# GRATITUDE_PRE_EXECUTION_CHECKLIST.md

Run every inspection query in a **read-only transaction** in the Supabase SQL editor.
Do not proceed if any check returns an unexpected result — investigate first.
None of these queries modify data.

---

## 1. Verify migration history and column state

```sql
-- Does the base table exist?
SELECT to_regclass('public.customer_sadhana_practice_sessions') AS base_table_exists;
-- Expected: non-null

-- What columns currently exist on the table?
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'customer_sadhana_practice_sessions'
ORDER BY ordinal_position;
```

**Interpret results:**
- `customer_id` absent, `firebase_uid` NOT NULL → migration 202612130001 not applied. Script will add both.
- `customer_id` present, `firebase_uid` nullable → migration 202612130001 already applied. Script is still safe (all steps are idempotent).
- `customer_id` present, `firebase_uid` still NOT NULL → partial state. Script will fix it.

---

## 2. Verify RLS is enabled and check existing grants

**Why:** The script's preflight will halt if RLS is disabled. Also verify what grants exist so you know what authenticated clients can currently do.

```sql
SELECT relname, relrowsecurity, relforcerowsecurity
FROM pg_class
WHERE oid = 'public.customer_sadhana_practice_sessions'::regclass;
-- Expected: relrowsecurity = true
-- If false: run ALTER TABLE public.customer_sadhana_practice_sessions ENABLE ROW LEVEL SECURITY;
-- before running the script.

SELECT grantee, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND table_name = 'customer_sadhana_practice_sessions'
ORDER BY grantee, privilege_type;
-- Expected: authenticated has SELECT, INSERT, UPDATE (from migration 202611080001)
-- service_role has all privileges (bypasses RLS regardless)
```

---

## 3. List ALL existing RLS policies — identify every policy that will be dropped

**Why:** The script drops ALL policies by dynamic loop. You must know exactly what will be removed.

```sql
SELECT policyname, cmd, roles, permissive, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'customer_sadhana_practice_sessions'
ORDER BY policyname;
```

**Known policies from migration history:**

From migration 202611080001 (original — broken under Supabase Auth):
- `customer_sadhana_sessions_select_own` — `firebase_uid = (auth.jwt()->>'sub')`
- `customer_sadhana_sessions_insert_own` — `firebase_uid = (auth.jwt()->>'sub')`
- `customer_sadhana_sessions_update_own` — `firebase_uid = (auth.jwt()->>'sub')`

From migration 202612130001 (if applied — dual-identity, firebase branch is dead):
- `customer_sadhana_sessions_select_own` — `customer_id = auth.uid() OR (customer_id IS NULL AND firebase_uid = auth.jwt()->>'sub')`
- `customer_sadhana_sessions_insert_own` — same
- `customer_sadhana_sessions_update_own` — same

**What the script installs:**
- `customer_sadhana_sessions_select_own` — `customer_id = auth.uid()`
- `customer_sadhana_sessions_insert_own` — `customer_id = auth.uid()`
- `customer_sadhana_sessions_update_own` — `customer_id = auth.uid()`

**Access change:** The dead `firebase_uid = auth.jwt()->>'sub'` branch is removed. No active customer loses access because `auth.jwt()->>'sub'` is always a UUID under Supabase Auth, never a Firebase UID string. No admin or service-specific policy exists on this table — service_role bypasses RLS entirely.

If the query returns any policy not listed above, investigate before proceeding.

---

## 4. Check for rows where BOTH customer_id AND firebase_uid are NULL

**Why:** The identity constraint added in Step 4 requires at least one to be non-null. The original migration had `firebase_uid NOT NULL`, so this should be impossible — but verify.

```sql
SELECT count(*) AS both_null_rows
FROM public.customer_sadhana_practice_sessions
WHERE customer_id IS NULL AND firebase_uid IS NULL;
-- Expected: 0
-- If non-zero: the script's preflight will halt. Investigate those rows before proceeding.
-- Do NOT delete them without understanding their origin.
```

---

## 5. Check for duplicate rows before unique indexes are created

**Why:** The script creates two partial unique indexes on `customer_id`. If duplicates exist after the backfill, index creation will fail.

```sql
-- Step A: How many rows currently have customer_id populated?
-- (These already exist if migration 202612130001 was applied.)
SELECT count(*) AS rows_with_customer_id
FROM public.customer_sadhana_practice_sessions
WHERE customer_id IS NOT NULL;

-- Step B: How many rows will be backfilled by Step 3?
-- (firebase_uid matches a public.users row, customer_id currently NULL)
SELECT count(*) AS rows_to_backfill
FROM public.customer_sadhana_practice_sessions AS s
JOIN public.users AS u
  ON u.firebase_uid = s.firebase_uid
WHERE s.customer_id IS NULL
  AND s.firebase_uid IS NOT NULL
  AND u.firebase_uid IS NOT NULL;

-- Step C: How many rows will remain with customer_id NULL after backfill?
-- (firebase_uid has no matching public.users row — legacy orphaned rows)
SELECT count(*) AS rows_remaining_null
FROM public.customer_sadhana_practice_sessions AS s
WHERE s.customer_id IS NULL
  AND (
    s.firebase_uid IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM public.users AS u
      WHERE u.firebase_uid = s.firebase_uid
    )
  );
-- These rows satisfy the identity constraint via firebase_uid (if non-null).
-- They are inaccessible to current customers. They are NOT deleted by this script.

-- Step D: Check for duplicates that would violate customer_sadhana_customer_session
-- (includes rows that will have customer_id after backfill)
WITH post_backfill AS (
  SELECT
    COALESCE(s.customer_id, u.id) AS effective_customer_id,
    s.client_session_key
  FROM public.customer_sadhana_practice_sessions AS s
  LEFT JOIN public.users AS u
    ON u.firebase_uid = s.firebase_uid
    AND s.customer_id IS NULL
    AND u.firebase_uid IS NOT NULL
  WHERE COALESCE(s.customer_id, u.id) IS NOT NULL
    AND s.client_session_key IS NOT NULL
)
SELECT effective_customer_id, client_session_key, count(*) AS duplicates
FROM post_backfill
GROUP BY effective_customer_id, client_session_key
HAVING count(*) > 1;
-- Expected: 0 rows. If any returned, investigate before running the script.

-- Step E: Check for duplicates that would violate customer_sadhana_customer_one_open
WITH post_backfill AS (
  SELECT
    COALESCE(s.customer_id, u.id) AS effective_customer_id,
    s.practice_id,
    s.status
  FROM public.customer_sadhana_practice_sessions AS s
  LEFT JOIN public.users AS u
    ON u.firebase_uid = s.firebase_uid
    AND s.customer_id IS NULL
    AND u.firebase_uid IS NOT NULL
  WHERE COALESCE(s.customer_id, u.id) IS NOT NULL
    AND s.status = 'in_progress'
)
SELECT effective_customer_id, practice_id, count(*) AS duplicates
FROM post_backfill
GROUP BY effective_customer_id, practice_id
HAVING count(*) > 1;
-- Expected: 0 rows.
```

---

## 6. Verify the guard trigger current state

```sql
SELECT tgname, tgenabled
FROM pg_trigger
WHERE tgrelid = 'public.customer_sadhana_practice_sessions'::regclass
  AND NOT tgisinternal;

-- To see the current function body:
SELECT pg_get_functiondef(
  (SELECT tgfoid FROM pg_trigger
   WHERE tgrelid = 'public.customer_sadhana_practice_sessions'::regclass
     AND tgname = 'customer_sadhana_session_guard')
);
```

**What to look for:**
- Body references only `firebase_uid` (no `customer_id`): original from 202611080001. Script replaces correctly.
- Body already references `customer_id`: migration 202612130001 was applied. Script replaces with identical version — safe.

---

## 7. Verify an active gratitude practice exists

```sql
SELECT id, name, category, is_active, archived_at
FROM public.sadhana_practices
WHERE category = 'gratitude';
-- If 0 rows: create via admin panel before testing.
-- If rows exist but is_active=false or archived_at IS NOT NULL: activate via admin panel.
```

---

## 8. Verify sadhana_progress gratitude columns

```sql
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'sadhana_progress'
  AND column_name IN ('today_gratitude_done', 'total_gratitude_entries')
ORDER BY column_name;
-- Expected: 2 rows (confirmed present in dbschema.md).
-- If 0 rows: the script will halt. Do not proceed until resolved.
```

---

## Summary of destructive operations

| Operation | Reversible | Risk |
|---|---|---|
| `ALTER COLUMN firebase_uid DROP NOT NULL` | Yes (re-add NOT NULL, but would break new rows) | Low — relaxes constraint, no data deleted |
| `UPDATE ... SET customer_id = u.id` (backfill) | Yes (set back to NULL) | Low — only populates NULL rows, read-only join |
| `DROP POLICY` (all, dynamic loop) | Yes (recreate) | Medium — inside transaction, no enforcement gap |
| `CREATE POLICY customer_id = auth.uid()` | Yes (drop/recreate) | Low — correct policy for current auth |
| `CREATE OR REPLACE FUNCTION guard_...` | Yes (restore previous body) | Low — strictly more restrictive |
| `DROP TRIGGER / CREATE TRIGGER` | Yes | Low — recreates same trigger on updated function |

---

## FINAL EXECUTION DECISION

Before running GRATITUDE_FINAL_SAFE.sql, confirm ALL of the following:

- [ ] `customer_sadhana_practice_sessions` table exists
- [ ] RLS is enabled on the table (`relrowsecurity = true`)
- [ ] Zero rows have both `customer_id` and `firebase_uid` NULL (checklist item 4)
- [ ] Zero duplicate `(customer_id, client_session_key)` pairs after simulated backfill (checklist item 5D)
- [ ] Zero duplicate `(customer_id, practice_id)` in-progress pairs after simulated backfill (checklist item 5E)
- [ ] All existing RLS policies are identified and understood (checklist item 3)
- [ ] No unexpected policies exist on the table
- [ ] At least one active gratitude practice exists in `sadhana_practices`
- [ ] `sadhana_progress` has both `today_gratitude_done` and `total_gratitude_entries` columns
- [ ] You have a database backup or point-in-time recovery available

**If all boxes are checked:** safe to run.
**If any box is unchecked:** investigate and resolve before running.
