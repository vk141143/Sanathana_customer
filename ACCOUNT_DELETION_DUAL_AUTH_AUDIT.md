# Account Deletion — Dual Authentication Audit

## 1. How the deletion flow is triggered

```
ProfileView → confirmAccountDeletion()
  → onDeleteAccount() (prop from App.tsx)
    → deleteCurrentAccount() (accountDeletion.ts)
      → getCustomerAccessToken()
          → supabase.auth.getSession()
          → returns session.access_token (Supabase JWT)
      → supabase.functions.invoke('delete-account', { headers: { Authorization: Bearer <token> } })
```

**The token sent to the Edge Function is always a Supabase JWT.** There is no Firebase token path.

---

## 2. Edge Function identity verification

```typescript
// delete-account/index.ts
const token = bearerToken(request);           // Supabase JWT from Authorization header
const service = createServiceClient();         // service_role client
const customer = await verifyRequestCustomer(token, service);
```

`verifyRequestCustomer` calls `service.auth.getUser(token)` — this is Supabase's server-side JWT verification. It returns `data.user.id` which is the `auth.users.id` UUID.

**Firebase tokens are never accepted here.** `supabase.auth.getUser(firebaseToken)` would return an error or null.

Additionally, `supabase/config.toml` sets `verify_jwt = true` for `delete-account`, meaning Supabase's gateway rejects non-Supabase JWTs before the handler even runs.

---

## 3. Deletion flow — Group A: Unmigrated Firebase-only customers

### Can they trigger account deletion?

**No.** The deletion flow requires:
1. A valid Supabase session (`supabase.auth.getSession()` returns non-null).
2. A Supabase JWT accepted by `service.auth.getUser(token)`.

An unmigrated Firebase customer has no Supabase Auth account. `getCustomerAccessToken()` returns null. `deleteCurrentAccount()` throws: *"A valid customer session is required to delete your account."*

### What happens to their data?

Their data remains in the database indefinitely:
- `public.users` row (if they have one, keyed by `firebase_uid`).
- `customer_sadhana_practice_sessions` rows (keyed by `firebase_uid`).
- `sadhana_journeys`, `spiritual_reflections`, etc. (keyed by `firebase_uid`).
- `chant_sessions`, `user_chant_favourites` (keyed via `chant_identities.firebase_uid`).

### How would deletion work for them?

It would require a separate server-side process that:
1. Accepts a Firebase ID token.
2. Verifies it against Firebase Admin SDK.
3. Looks up `public.users` by `firebase_uid`.
4. Calls `begin_customer_deletion` with `p_user_id = public.users.id` and `p_auth_user_id = public.users.id` (if the user was migrated) or a custom deletion path.
5. Calls Firebase Admin SDK to delete the Firebase account.

**This path does not exist in the current codebase.**

---

## 4. Deletion flow — Group B: Migrated Firebase customers (have Supabase Auth account)

### Identity verification
1. Customer logs in via `supabase.auth.signInWithPassword()`.
2. `auth.users.id` = `public.users.id` (same UUID).
3. `public.users.firebase_uid` = their legacy Firebase UID (still set as data).
4. Edge Function receives Supabase JWT, verifies via `service.auth.getUser(token)`.
5. `customer.token.subject` = `auth.users.id` (UUID).
6. `customer.profile.id` = `public.users.id` (same UUID, read from DB).
7. `customer.profile.legacyFirebaseUid` = Firebase UID string (read from `public.users.firebase_uid`).

### What `begin_customer_deletion` does for them

Called with `p_user_id = UUID`, `p_auth_user_id = UUID` (same value).

The RPC:
1. Reads `public.users` by `id = UUID` → gets `legacy_firebase_uid = 'firebase-xxx'`.
2. Deletes `user_device_tokens`, `sessions` by `user_id = UUID`.
3. Removes UUID from `notifications.target_user_ids`.
4. Deletes `support_tickets` by `user_id = UUID`.
5. Deletes `sadhana_progress` and `sadhana_practice_log` by both `user_id = UUID` and `firebase_uid = 'firebase-xxx'`.
6. Deletes `sadhana_journeys`, `spiritual_journey_events`, `spiritual_milestone_awards`, `spiritual_reflections`, `user_meditation_*` by `firebase_uid = 'firebase-xxx'`.
7. Deletes `chant_sessions`, `user_chant_favourites` via `chant_identities` where `firebase_uid = 'firebase-xxx'`.
8. Deletes `customer_sadhana_practice_sessions` by `customer_id = UUID` OR `firebase_uid = 'firebase-xxx'`.
9. Deletes `sadhana_milestones` by `user_id = UUID`.
10. Erases `sadhana_xp.*` by `customer_id = UUID`.
11. Nullifies `pravachanas.created_by/updated_by`.
12. Deletes `public.users` row (triggers XP erase).

### Firebase account deletion

**The Edge Function does NOT delete the Firebase account.** It only calls `deleteSupabaseUserAsAdmin(service, customer.token.subject)` which deletes `auth.users`. The Firebase account (if still active) is left intact.

This is a gap: a migrated customer who still has a Firebase account will have their Supabase Auth account deleted but their Firebase account will remain. Since there is no active Firebase login path, this is low risk in practice, but it is not a complete deletion.

---

## 5. Deletion flow — Group C: New Supabase Auth customers (no Firebase UID)

### Identity verification
Same as Group B, except `public.users.firebase_uid` = NULL.

### What `begin_customer_deletion` does for them

Same as Group B, except:
- `legacy_firebase_uid` = NULL.
- All `firebase_uid`-keyed deletions are skipped (the RPC checks `v_legacy_firebase_uid IS NOT NULL` before those loops).
- Only UUID-keyed deletions run.

### Auth account deletion
`deleteSupabaseUserAsAdmin(service, UUID)` — deletes `auth.users` row. Complete.

---

## 6. `begin_customer_deletion` RPC — identity safety analysis

```sql
IF p_auth_user_id IS NULL
   OR (p_user_id IS NOT NULL AND p_user_id <> p_auth_user_id) THEN
  RAISE EXCEPTION 'A verified Supabase Auth identity is required';
END IF;
v_customer_id := p_auth_user_id;

SELECT au.email INTO v_auth_email
  FROM auth.users AS au WHERE au.id = p_auth_user_id;
IF NOT FOUND THEN
  RAISE EXCEPTION 'Supabase Auth identity was not found';
END IF;
```

- `p_auth_user_id` is verified against `auth.users` — cannot be spoofed.
- `p_user_id` must equal `p_auth_user_id` if non-null — prevents cross-account deletion.
- `legacy_firebase_uid` is read from `public.users.firebase_uid` — never caller-supplied.
- Email is read from `auth.users` — never caller-supplied.
- **No deletion is based on email matching alone.**
- **Firebase UID is never used as a deletion key for UUID-keyed tables.**

---

## 7. Table-by-table identity correctness

| Table | Key used | Correct for Group B (migrated Firebase) | Correct for Group C (new Supabase) |
|---|---|---|---|
| `public.users` | `id = UUID` | ✅ | ✅ |
| `public.sessions` | `user_id = UUID` | ✅ | ✅ |
| `public.user_device_tokens` | `user_id = UUID` | ✅ | ✅ |
| `public.support_tickets` | `user_id = UUID` | ✅ | ✅ |
| `public.notifications` | `UUID in target_user_ids[]` | ✅ | ✅ |
| `public.sadhana_progress` | `user_id = UUID` AND `firebase_uid = legacy` | ✅ Both paths | ✅ UUID only |
| `public.sadhana_practice_log` | `user_id = UUID` AND `firebase_uid = legacy` | ✅ Both paths | ✅ UUID only |
| `public.sadhana_milestones` | `user_id = UUID` | ✅ | ✅ |
| `public.customer_sadhana_practice_sessions` | `customer_id = UUID` OR `firebase_uid = legacy` | ✅ Both paths | ✅ UUID only |
| `public.sadhana_journeys` | `firebase_uid = legacy` | ✅ (if legacy UID set) | ✅ (skipped, NULL) |
| `public.spiritual_journey_events` | `firebase_uid = legacy` | ✅ | ✅ (skipped) |
| `public.spiritual_milestone_awards` | `firebase_uid = legacy` | ✅ | ✅ (skipped) |
| `public.spiritual_reflections` | `firebase_uid = legacy` | ✅ | ✅ (skipped) |
| `public.user_meditation_*` | `firebase_uid = legacy` | ✅ | ✅ (skipped) |
| `public.chant_sessions` | via `chant_identities.firebase_uid = legacy` | ✅ | ✅ (skipped) |
| `public.user_chant_favourites` | via `chant_identities.firebase_uid = legacy` | ✅ | ✅ (skipped) |
| `sadhana_xp.*` | `customer_id = UUID` | ✅ | ✅ |

---

## 8. Gaps and risks

### Gap 1: Unmigrated Firebase customers cannot delete their accounts
No deletion path exists for customers who never migrated to Supabase Auth. Their data persists indefinitely. This requires a separate server-side process outside the current Edge Function architecture.

### Gap 2: Firebase account not deleted for migrated customers
`deleteSupabaseUserAsAdmin` only deletes `auth.users`. The Firebase account (if still active) is not deleted. Since there is no active Firebase login path, this is low risk but incomplete from a GDPR/data-deletion perspective.

### Gap 3: `customer_sadhana_practice_sessions` rows keyed only by `firebase_uid`
For migrated Firebase customers, rows created before migration `202612130001` may have `customer_id = NULL` and `firebase_uid = 'firebase-xxx'`. The deletion RPC handles this correctly via the `firebase_uid = legacy` branch. Confirmed safe.

### Gap 4: `spiritual_milestone_awards.customer_id` (added by migration `202612130001`)
The deletion RPC deletes `spiritual_milestone_awards` by `firebase_uid = legacy`. It does NOT delete by `customer_id`. For migrated customers whose milestone awards were backfilled with `customer_id`, the `firebase_uid` may be NULL on those rows (if the backfill set `customer_id` but cleared `firebase_uid`). Check whether the backfill in `202612130001` preserved `firebase_uid` — it does: `UPDATE ... SET customer_id = u.id FROM public.users WHERE firebase_uid = u.firebase_uid AND customer_id IS NULL` — `firebase_uid` is not cleared. Safe.

---

## 9. SQL changes required

**`account_deletion_setup.sql` is correct as written for Groups B and C.**

No SQL changes are needed for the current active customer population (migrated Firebase + new Supabase Auth).

For Gap 1 (unmigrated Firebase customers), a separate deletion workflow would be needed — but this is a product/operational decision, not a SQL migration. It cannot be safely implemented without a Firebase Admin SDK integration that does not currently exist.

For Gap 2 (Firebase account not deleted), this is an Edge Function concern, not a SQL concern.

---

## 10. Summary

| Requirement | Group A (unmigrated Firebase) | Group B (migrated Firebase) | Group C (new Supabase) |
|---|---|---|---|
| Can trigger deletion via UI | ❌ No login path | ✅ Yes | ✅ Yes |
| Identity verified server-side | N/A | ✅ Supabase JWT + `auth.users` | ✅ Supabase JWT + `auth.users` |
| All owned records deleted | N/A | ✅ Both UUID + Firebase UID paths | ✅ UUID path |
| Supabase Auth account deleted | N/A | ✅ Yes | ✅ Yes |
| Firebase account deleted | N/A | ❌ Not implemented | N/A |
| Retry/recovery supported | N/A | ✅ `customer_deletion_jobs` | ✅ `customer_deletion_jobs` |
| `account_deletion_setup.sql` correct | N/A | ✅ Yes | ✅ Yes |
