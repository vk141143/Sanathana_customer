# Account Deletion – Database Audit

## 1. Full Deletion Lifecycle

```
1. User taps "Delete Account" in ProfileView
2. Confirmation dialog shown
3. User confirms → deleteCurrentAccount() called (accountDeletion.ts)
4. getCustomerAccessToken() fetches Firebase ID token
5. POST /functions/v1/delete-account with Bearer token
6. Edge Function (delete-account/index.ts):
   a. verifyRequestCustomer() — verifies Firebase token, resolves Supabase Auth UUID
   b. hasRecentAuthentication() — checks token authTime (re-auth guard)
   c. profile.id === token.subject check (identity match guard)
   d. service.rpc('begin_customer_deletion', { p_user_id, p_auth_user_id })
      → SQL RPC deletes all user-owned records in one transaction
      → Returns job_id, profile_id, auth_user_id, legacy_firebase_uid
   e. deleteSupabaseUserAsAdmin(service, auth_user_id) — removes auth.users row
   f. service.rpc('record_customer_deletion_attempt', { p_job_id }) — records success
   g. service.rpc('finish_customer_deletion', { p_job_id }) — removes job row
7. If step 6e fails: job remains in customer_deletion_jobs for reconciliation
8. reconcile-account-deletions Edge Function retries pending jobs (scheduler-triggered)
```

---

## 2. Identity Mapping

| Identity | Column | Table | Notes |
|---|---|---|---|
| Supabase Auth UUID | `auth.users.id` | `auth.users` | Authoritative for all new records |
| Public profile UUID | `public.users.id` | `public.users` | Same value as `auth.users.id` after migration `202612130001` |
| Legacy Firebase UID | `public.users.firebase_uid` | `public.users` | Text, nullable, legacy only |
| Chant identity UUID | `chant_identities.id` | `public.chant_identities` | Derived from `firebase_uid` |

**Critical rule in `begin_customer_deletion(uuid, uuid)`:**
- `p_auth_user_id` must equal `auth.users.id` — verified against `auth.users` table.
- `p_user_id` must equal `p_auth_user_id` if non-null (enforced by the RPC).
- `legacy_firebase_uid` is read from `public.users.firebase_uid` — never passed by the caller.
- Firebase UID is **never** used as a deletion key for tables that have a UUID owner column.

---

## 3. Table-by-Table Ownership Mapping

| Table | Ownership column | Identity type | Deletion action | Verified in RPC |
|---|---|---|---|---|
| `public.users` | `id` | `auth.users.id` UUID | DELETE | ✅ Yes |
| `public.sessions` | `user_id` | `public.users.id` UUID | DELETE | ✅ Yes |
| `public.user_device_tokens` | `user_id` | `public.users.id` UUID | DELETE | ✅ Yes |
| `public.support_tickets` | `user_id` | `public.users.id` UUID | DELETE (owned) | ✅ Yes |
| `public.notifications` | `target_user_ids[]` | `public.users.id` UUID | array_remove (not delete) | ✅ Yes |
| `public.sadhana_progress` | `user_id` + `firebase_uid` | dual | DELETE (both identity paths) | ✅ Yes |
| `public.sadhana_practice_log` | `user_id` + `firebase_uid` | dual | DELETE (both identity paths) | ✅ Yes |
| `public.sadhana_milestones` | `user_id` | `auth.users.id` UUID | DELETE | ✅ Yes |
| `public.customer_sadhana_practice_sessions` | `customer_id` + `firebase_uid` | dual | DELETE (both identity paths) | ✅ Yes |
| `public.sadhana_journeys` | `firebase_uid` | legacy Firebase UID | DELETE | ✅ Yes (if legacy UID present) |
| `public.spiritual_journey_events` | `firebase_uid` | legacy Firebase UID | DELETE | ✅ Yes |
| `public.spiritual_milestone_awards` | `firebase_uid` | legacy Firebase UID | DELETE | ✅ Yes |
| `public.spiritual_reflections` | `firebase_uid` | legacy Firebase UID | DELETE | ✅ Yes |
| `public.user_meditation_reflections` | `firebase_uid` | legacy Firebase UID | DELETE | ✅ Yes |
| `public.user_meditation_sessions` | `firebase_uid` | legacy Firebase UID | DELETE | ✅ Yes |
| `public.user_meditation_preferences` | `firebase_uid` | legacy Firebase UID | DELETE | ✅ Yes |
| `public.chant_sessions` | `user_id` | `chant_identities.id` UUID | DELETE via chant identity | ✅ Yes |
| `public.user_chant_favourites` | `user_id` | `chant_identities.id` UUID | DELETE via chant identity | ✅ Yes |
| `public.chant_identities` | `firebase_uid` | legacy Firebase UID | DELETE | ✅ Yes |
| `public.chant_admin_bindings` | `firebase_uid` | legacy Firebase UID | DELETE (inactive admin only) | ✅ Yes |
| `public.chant_daily_stats` | `user_id` | `public.users.id` UUID | DELETE | ✅ Yes |
| `public.pravachanas` | `created_by`, `updated_by` | `auth.users.id` UUID | SET NULL (preserve content) | ✅ Yes |
| `public.pravachana_uploads` | `owner_id` | `auth.users.id` UUID | BLOCKS deletion if present | ✅ Yes (guard) |
| `sadhana_xp.*` (10 tables) | `customer_id` | `public.users.id` UUID | DELETE via `erase_customer_xp()` | ✅ Yes |
| `public.auth_otps` | `email` | email text | NOT deleted (no user_id FK) | ⚠️ Not covered |
| `public.customer_endpoint_rate_limits` | `user_id` | `public.users.id` UUID | CASCADE (FK ON DELETE CASCADE) | ✅ Automatic |
| `public.customer_deletion_jobs` | `auth_user_id` | `auth.users.id` UUID | DELETE via finish_customer_deletion | ✅ Yes |

### Tables NOT covered and why

| Table | Reason |
|---|---|
| `public.auth_otps` | Keyed by email only, no `user_id` FK. OTPs expire automatically via `cleanup_expired_otps()`. No PII risk after expiry. |
| `public.admin_users` | Admin accounts require separate audited offboarding. Active admins are blocked from deletion. |
| `public.banner_images`, `public.daily_quotes`, `public.festivals`, etc. | Shared content, not user-owned. |
| `public.meditation_*` (catalog tables) | Admin-managed content, not user-owned. |
| `public.chant_*` (catalog tables) | Admin-managed content, not user-owned. |

---

## 4. Storage and Managed Media

### Cloudflare R2 (TTS audio cache)
- Per-function-instance memory cache only (no persistent R2 keys tied to a user).
- Optional R2 bucket configured via `CLOUDFLARE_R2_*` env vars.
- TTS cache keys are derived from `slokaId + language`, not from user identity.
- **No user-owned R2 objects to clean up.**

### Supabase Storage / `pravachana_uploads`
- `pravachana_uploads.owner_id` references `auth.users(id)`.
- The RPC **blocks deletion** if any row exists with `owner_id = p_auth_user_id`.
- Error code `23503` is returned to the Edge Function, which returns HTTP 409.
- The user must transfer or remove managed media before account deletion proceeds.
- **This is intentional and safe.** No user media is silently deleted.

### Storage cleanup safety
- Storage objects are NOT deleted by the SQL RPC.
- The Edge Function does not call any storage delete API.
- If a user has uploaded media, deletion is blocked at the database level.
- This prevents orphaned storage objects and accidental deletion of shared content.

---

## 5. RPC and Edge Function Dependencies

### RPCs (all in migration `202612150001`)

| RPC | Signature | Purpose |
|---|---|---|
| `begin_customer_deletion` | `(p_user_id uuid, p_auth_user_id uuid)` | Main deletion transaction |
| `finish_customer_deletion` | `(p_job_id uuid)` | Removes job after auth deletion |
| `record_customer_deletion_attempt` | `(p_job_id uuid, p_error_code text DEFAULT NULL)` | Records attempt/failure |
| `erase_customer_xp` | `(p_customer_id uuid)` | Deletes all sadhana_xp.* rows |

All RPCs are `SECURITY DEFINER`, restricted to `service_role` only.

### Edge Functions

| Function | Trigger | Purpose |
|---|---|---|
| `delete-account` | Customer POST request | Main deletion flow |
| `reconcile-account-deletions` | Scheduler (ACCOUNT_DELETION_RECOVERY_SECRET) | Retries pending jobs |

---

## 6. Security Risks and Observations

1. **Active admin protection**: `begin_customer_deletion` checks `admin_users.is_active` and blocks deletion if the account email matches an active admin. ✅ Safe.

2. **Managed media guard**: Deletion is blocked if `pravachana_uploads` has rows owned by the customer. ✅ Safe.

3. **XP cross-reference guard**: If another customer's XP ledger references the target customer's ledger via `adjustment_of`, deletion is blocked. ✅ Safe.

4. **Identity mismatch guard**: `p_user_id` must equal `p_auth_user_id` if non-null. ✅ Safe.

5. **Re-authentication guard**: `hasRecentAuthentication(customer.token.authTime)` in the Edge Function. ✅ Safe.

6. **`auth_otps` not cleaned up**: Low risk — OTPs expire in 10 minutes and are cleaned by `cleanup_expired_otps()`. No action needed.

7. **`chant_daily_stats` deletion**: The RPC deletes `chant_daily_stats WHERE user_id = p_user_id`. This table is referenced in the test schema but **not in `dbschema.md`**. See mismatch section below.

8. **`customer_streak_milestones` deletion**: The legacy 4-argument RPC variant deletes this table. The current 2-argument RPC does NOT. This table is not in `dbschema.md`. If it exists, rows may be orphaned.

---

## 7. Schema vs Code Mismatches

| Item | `dbschema.md` | Code / Migration | Risk |
|---|---|---|---|
| `chant_daily_stats` | Not present | Referenced in `begin_customer_deletion` RPC and test schema | Low — RPC uses `to_regclass()` guard |
| `customer_streak_milestones` | Not present | Referenced in legacy 4-arg RPC variant only | Low — legacy path only |
| `customer_deletion_jobs.firebase_uid` | Not present (column is `legacy_firebase_uid` in final RPC) | Migration creates column as `legacy_firebase_uid` | ⚠️ See note below |

### `customer_deletion_jobs` column name discrepancy

The migration creates the table with column `legacy_firebase_uid text`. The `reconcile-account-deletions` Edge Function selects `id, auth_user_id` only — no issue. The `begin_customer_deletion` RPC returns `legacy_firebase_uid` in its result set. The Edge Function reads `job.auth_user_id` and `job.profile_id` — consistent. ✅ No functional issue.

---

## 8. Missing Database Objects

After reviewing all migrations, **the following objects required by the account deletion feature are already created by migration `202612150001`**:

- `public.customer_deletion_jobs` table ✅
- `public.begin_customer_deletion(uuid, uuid)` RPC ✅
- `public.finish_customer_deletion(uuid)` RPC ✅
- `public.record_customer_deletion_attempt(uuid, text)` RPC ✅
- `public.erase_customer_xp(uuid)` RPC ✅
- `public.customer_endpoint_rate_limits` table ✅
- `public.consume_customer_rate_limit(uuid, text)` RPC ✅

**The only missing object** is the `support_tickets.user_id` column and its FK, which is also added by migration `202612150001`.

**Conclusion**: If migration `202612150001` has been applied, the account deletion feature is database-complete. If it has NOT been applied, `account_deletion_setup.sql` must be executed.
