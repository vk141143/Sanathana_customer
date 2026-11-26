# Manual XP security migration

Prepared against the five live policies supplied on 2026-11-18. The migration is
ready for manual execution **after the diagnostic gates below pass**. No SQL was
executed locally or remotely during this review. Live function ownership, ACLs,
schema compatibility and PostgREST claims have not been independently confirmed.

## Files and exact changes

- `supabase/migrations/20240102_xp_system_fix.sql`: retains its filename,
  transaction, unique detection including both DEFERRABLE exclusions, and both
  trigger function bodies. Replaces broad policy loops with five explicit drops
  and two SELECT policy creations. Corrects explanatory comments and moves the
  obsolete inline diagnostics/test plan into the files below.
- `scripts/xp-security-pre.sql`: separate D1-D8 diagnostic queries.
- `scripts/xp-security-post.sql`: separate V1-V7 verification queries.
- This runbook: execution gates, source findings, D6 and functional tests.

The only write policies removed are `Users can insert own progress`,
`Users can update own progress`, and `Users can insert own practice log`.
`Users can view own progress` and `Users can view own practice log` are recreated
under their existing names, with the same PUBLIC role scope and permissive
SELECT behavior, using `firebase_uid = (auth.jwt() ->> 'sub')`.
No unknown policy is deleted. Review unexpected policies before proceeding:
an extra permissive write or ALL policy can reopen customer writes, and an old
`auth.uid()` SELECT expression can fail when a Firebase subject is not a UUID.

## Finalizer and admin access findings

`202611170001_customer_xp.sql:723` defines
`public.finalize_customer_sadhana_xp(text,text,uuid,uuid,text,text,numeric,numeric,text,uuid)`
as SECURITY DEFINER with `search_path=pg_catalog`. It maps the verified Firebase
UID through `public.users.firebase_uid`, locks the corresponding XP account,
rejects duplicate progress owners, invokes the atomic award operations, inserts
only `firebase_uid` when no progress row exists, then updates the snapshot.
It does **not** use ON CONFLICT. The unique constraint is not a syntactic
requirement for that flow; it enforces one non-NULL Firebase owner per progress
row against other writers. It is retained as requested. Neither identity is
cast into the other, and no customer email fallback is used.

The source grants finalizer EXECUTE to service_role and revokes it from PUBLIC,
anon and authenticated. Owner/superuser execution remains normal. The final
statements revoke service_role access to the three split-write helpers
`attest_sadhana_xp_source`, `record_sadhana_completion`, and `award_sadhana_xp`;
do not regrant these based on the old migration comments. The source contains no
ALTER OWNER for the finalizer: its owner is the role that created it, which cannot
be named from source alone. D7 returns the actual owner, effective privileges,
security attributes and full live definition. Confirm its owner has the required
table privileges and can bypass RLS (superuser/BYPASSRLS, or table owner without
FORCE ROW LEVEL SECURITY). SECURITY DEFINER alone does not guarantee RLS bypass.

`server/sadhanaXp/router.ts` creates a server-only client with
`SUPABASE_SERVICE_ROLE_KEY`; `repository.ts` invokes the exact finalizer signature.
`auth.ts` verifies Firebase tokens, including issuer, audience and revocation;
`service.ts` binds evidence to that identity. The Netlify handler uses the same
router. The Sadhana browser client uses the anon key plus Firebase `accessToken`.
No service key is referenced by this frontend path. Deployment secrets and
third-party auth configuration still require operator verification.

The sibling admin application inspected is
`../devotiona_admin-main/devotiona_admin-main`:

- `src/services/sadhanaXpAdmin.ts` calls Supabase RPCs for reports, configuration,
  reconciliation and adjustments. Its client uses an anon key with the signed-in
  Supabase session. No direct frontend access to these two tables was found.
- Its `server/sadhanaXp/router.ts` forwards a verified Supabase admin JWT for admin
  RPC calls; it uses service_role separately for customer completion processing.
- Migrations 026-027 and 029-034 implement SECURITY DEFINER admin entry points
  with `sadhana_xp.admin_actor` authorization and authenticated EXECUTE grants.
  Legacy reconciliation reads occur within these functions. Adjustments operate
  on the XP account/ledger, not direct customer snapshot writes.

Those RPCs, grants, owners, underlying XP tables and role checks are untouched.
Service-role table access and its JWT-based XP guard fast path are untouched.
No additional admin policies are needed for these inspected access paths.
D7/V7 and the admin smoke test verify that the deployed installation matches.
Do not reapply the earlier XP bundle or sibling admin migrations as part of this task.

## Manual sequence and gates

1. Use a quiet maintenance window, retain a normal backup, and run D1-D8 from
   `scripts/xp-security-pre.sql` in SQL Editor. Save the results privately.
   The file is read-only. Complete the separate D6 HTTP test below as well.
2. Stop if required columns are absent or incorrectly typed, progress `user_id`
   is NOT NULL, non-NULL Firebase duplicates exist, policy definitions differ
   unexpectedly, trigger/function names collide with unrelated implementations,
   or finalizer ownership/grants/claims fail their checks. All snapshot columns
   referenced by the D7 finalizer definition must exist with compatible types
   and defaults. Its Firebase-only INSERT must satisfy all required columns/FKs.
   Integer snapshots also require account balances to fit their integer range.
   Missing finalizer or XP objects require a separate deployment review.
3. D3 must show an existing qualifying unique object or an available
   `sadhana_progress_firebase_uid_key` constraint/index name. Do not automatically
   drop a conflicting object. Multiple NULL Firebase UIDs are permitted and are
   not a reason to delete or merge customer data. Existing deferrable constraints
   are preserved. Adding another unique index does not by itself guarantee a
   future ON CONFLICT statement will avoid a matching deferrable index.
4. Inspect D5 for all triggers on both tables. The migration replaces only
   `sadhana_progress_updated_at` and `xp_balance_guard`. A legacy
   `trg_sadhana_progress_updated_at` calling the ordinary timestamp helper may
   remain. The shared helper and its other attachments must stay unchanged.
5. Review D8 routines and their helpers for claims mutation, arbitrary SQL and
   unauthorized writes. Includes INVOKER as well as DEFINER functions, overloads,
   PUBLIC/inherited grants and any extra API-exposed schemas. This is a source
   audit, not proof from a keyword search. Do not proceed with an unsafe path.
6. Run the complete `20240102_xp_system_fix.sql` once in SQL Editor as the
   authorized migration owner. It contains BEGIN/COMMIT. On any error, issue
   ROLLBACK in that session if still open; investigate before retrying. Ordinary
   unique creation can lock the table. Do not run db push or migration repair.
7. Run V1-V7 from `scripts/xp-security-post.sql` before resuming writes. Compare
   row counts/fingerprints with D2 and all existing RPC owners/ACLs/definitions
   with D7. Unexpected differences require investigation, not automatic cleanup.
8. Run the functional checks below with dedicated test accounts, then repeat
   V2, V3, V5 and V7 to confirm no test objects or permissions remain.

## D6: actual request claims

SQL Editor session claims cannot validate an HTTP request. Manually create this
temporary, read-only INVOKER RPC in SQL Editor. CREATE intentionally fails if the
name already exists; do not overwrite an unknown function. This setup is separate
from the read-only diagnostic file and from the migration.

```sql
BEGIN;
CREATE FUNCTION public.diag_xp_security_claims_20261118()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'role', nullif(current_setting('request.jwt.claims',true),'')::jsonb ->> 'role',
    'sub', nullif(current_setting('request.jwt.claims',true),'')::jsonb ->> 'sub');
$$;
REVOKE ALL ON FUNCTION public.diag_xp_security_claims_20261118() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.diag_xp_security_claims_20261118() TO authenticated,service_role;
COMMIT;
```

Call `rpc('diag_xp_security_claims_20261118')` twice: first through the Sadhana
Firebase client (anon key plus `accessToken: () => currentUser.getIdToken()`),
then through the backend service client. Check errors as well as data. Expected:
customer role `authenticated` and exact Firebase UID `sub`; backend role
`service_role`. Supabase Firebase third-party auth must already be configured.
Do not pass Firebase tokens to `supabase.auth.setSession`, use the shared anon-only
client as a substitute, or copy the service key into browser code. A rejected
token, missing role or wrong subject is a failed gate, not a reason to weaken RLS.

Always remove the diagnostic RPC after both calls, including if a call fails:

```sql
DROP FUNCTION public.diag_xp_security_claims_20261118();
```

## Functional checks after verification

1. With two Firebase test accounts, SELECT must expose only each account's own
   rows on both tables. An anonymous request must expose none. Exercise actual
   HTTP clients so JWT verification is included.
2. Try customer INSERT and UPDATE on both tables, including nonzero XP. Inserts
   must fail; UPDATE can fail or affect zero rows. Read back as an authorized
   operator to confirm data did not change. Direct customer finalizer RPC must
   be denied. Do not create temporary write policies or public DEFINER writers.
3. In isolated rollback-only SQL Editor tests on an existing test row, test the
   guard with claims empty, malformed JSON, `{}`, and role `authenticated`:
   an actual change to each XP column must raise 42501. Set test claims using
   SET LOCAL within each transaction, and ROLLBACK after each case, including
   errors. Also verify a non-XP change with XP unchanged succeeds for the
   privileged test operator and is rolled back. These simulated claims test
   guard branches only; they do not replace D6. Never commit test mutations.
4. Use the real backend completion endpoint with a verified completed meditation
   or japa source and a stable idempotency key. Existing reconciliation,
   published configuration, feature flags and enabled award rules are
   prerequisites; this migration does not activate them. Expect confirmed XP
   consistent with the configured award, and matching ledger/account/snapshot.
   Retry the same source/key: no additional award. A confirmed zero award or
   replay need not increase the balance. Unverified categories remain rejected.
5. In the admin app, check reports, configuration reads and reconciliation review
   with an authorized admin; unauthorized users must remain denied. If testing
   adjustments, use the established audited test-account workflow only.

## Static validation outcome

Manual static review passed for the complete migration and diagnostic SQL:
transaction boundaries, PL/pgSQL declarations/RETURN/exception handling,
pg_attribute lookup, conkey's one-based and indkey's zero-based indexing,
INCLUDE-aware indnkeyatts, partial/invalid/not-ready/deferrable exclusions,
identifier quoting, trigger signatures/order, exact policy names/predicates,
function security defaults and preservation of existing RPC grants.
The guard remains INVOKER and rejects XP changes when claims are absent,
malformed, missing a role or not service_role. INSERT protection comes from
RLS/restricted server access; this is intentionally an UPDATE guard.

The migration has no customer DML, reward configuration changes, streak changes,
or edits to other functions/tables/policies. Existing level names/thresholds,
35/35/20/10 activity weights and 60% daily threshold remain unchanged. No mantra,
gratitude or scripture award path is activated. Reruns recreate the same named
policies/triggers and skip qualifying uniqueness; data and RPC grants remain.

Validation was static inspection plus structural source checks, not PostgreSQL
compilation, SQL execution or a live database test. No SQL parser was installed
in this environment. The supplied policy inventory is confirmed user evidence;
the other live gates remain for the operator. Conditional readiness must not be
read as a claim that those checks have already passed.

## Development-only customer XP diagnostic

The customer dashboard includes a read-only diagnostic only in a development
build. The server endpoint is available only when `NODE_ENV` is `development`
or `test` and `SADHANA_XP_DIAGNOSTICS_ENABLED=true`; it is not exposed in
production. It authenticates the signed-in Firebase user and reports only that
user's summary fields, configured adapter approval states, and recent confirmed
award metadata. It never returns tokens, other users' records, or activity text.

The diagnostic does not read the restricted database awards control flag or
invoke `finalize_customer_sadhana_xp`. Its finalizer status is `not_run` until a
real eligible test activity is completed through the normal flow. Do not treat
the diagnostic response as evidence that an award was attempted or that XP is
counting; perform the isolated functional procedure above for that claim.
