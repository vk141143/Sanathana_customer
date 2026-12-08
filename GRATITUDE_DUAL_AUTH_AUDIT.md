# Gratitude Feature — Dual Authentication Audit

## 1. Which authentication path does Gratitude use?

The service-backed Gratitude path (`gratitudeExperience.ts` + `practiceSessions.ts`) uses:

```
practiceSessionStore
  → createPracticeSessionStore(getCustomerSupabase, resolveCanonicalCustomer)
  → resolveCanonicalCustomer()
      → supabase.auth.getSession()
      → reads public.users by id = session.user.id
      → returns { customerId: public.users.id, legacyFirebaseUid: public.users.firebase_uid }
```

All Supabase queries use `customer_id = user.customerId` where `customerId = auth.users.id`.

**`getCustomerSupabase()` uses `supabase.auth.getSession()` as its `accessToken` provider.** This means every query to `customer_sadhana_practice_sessions` carries the Supabase JWT, and RLS evaluates `auth.uid()` as the Supabase UUID.

---

## 2. Can existing Firebase-only customers save Gratitude reflections?

### Scenario A: Legacy Firebase customer, NOT migrated to Supabase Auth

- They cannot log in via the current UI (no Firebase login path exists).
- `supabase.auth.getSession()` returns null.
- `resolveCanonicalCustomer()` returns null.
- `practiceSessionStore.loadOrStart()` throws: *"Sign in to save Sadhana practice progress."*
- **Result: Cannot save or retrieve Gratitude reflections. Blocked at identity resolution.**

### Scenario B: Legacy Firebase customer, migrated to Supabase Auth

- They log in via `supabase.auth.signInWithPassword()`.
- `auth.users.id` = `public.users.id` (same UUID).
- `public.users.firebase_uid` = their legacy Firebase UID (still set).
- `resolveCanonicalCustomer()` returns `{ customerId: UUID, legacyFirebaseUid: 'firebase-xxx' }`.
- `practiceSessionStore` queries by `customer_id = UUID`.
- **Result: Can save and retrieve Gratitude reflections, provided migration `202612130001` has been applied.**

---

## 3. Can new Supabase Auth customers save Gratitude reflections?

- They log in via `supabase.auth.signInWithPassword()`.
- `auth.users.id` = `public.users.id`.
- `public.users.firebase_uid` = NULL.
- `resolveCanonicalCustomer()` returns `{ customerId: UUID, legacyFirebaseUid: null }`.
- `practiceSessionStore` queries by `customer_id = UUID`.
- **Result: Can save and retrieve Gratitude reflections, provided migration `202612130001` has been applied.**

---

## 4. RLS policy analysis for `customer_sadhana_practice_sessions`

### After migration `202612130001` (dual-identity policies):

```sql
USING (
  customer_id = auth.uid()
  OR (customer_id IS NULL AND firebase_uid = (auth.jwt() ->> 'sub'))
)
```

| Customer group | `auth.uid()` | `auth.jwt()->>'sub'` | `customer_id` | `firebase_uid` | RLS result |
|---|---|---|---|---|---|
| New Supabase Auth | UUID | UUID | UUID (same) | NULL | ✅ Passes via `customer_id = auth.uid()` |
| Migrated Firebase | UUID | UUID | UUID (same) | Firebase UID | ✅ Passes via `customer_id = auth.uid()` |
| Unmigrated Firebase | N/A | N/A | NULL or Firebase UID | Firebase UID | ❌ Cannot authenticate |

### Critical finding: `firebase_uid` fallback in RLS

The second branch `firebase_uid = (auth.jwt() ->> 'sub')` is designed for legacy rows where `customer_id IS NULL`. Since `auth.jwt() ->> 'sub'` is always a Supabase UUID (never a Firebase UID), this branch **only matches rows where `firebase_uid` happens to equal the Supabase UUID** — which never happens in practice. This branch is effectively dead for Firebase UID rows.

**This is not a bug** — it is the correct behavior. Legacy Firebase-keyed rows (where `firebase_uid` is a Firebase UID string like `"abc123xyz"`) cannot be accessed via Supabase RLS because there is no Supabase Auth session for unmigrated Firebase customers. The only way to access those rows is via `service_role` (server-side).

---

## 5. `GratitudeExperience.tsx` — no auth dependency

The standalone `GratitudeExperience.tsx` component has no authentication dependency. It works identically for all customer groups because it stores nothing in the database. This is confirmed by the test asserting the bundle contains neither `fetchActiveSadhanaPractices` nor `practiceSessionStore`.

---

## 6. Missing implementation for Firebase-only customers

If the product requirement is that **unmigrated Firebase customers must be able to save Gratitude reflections**, the following is missing:

1. A Firebase login path in the frontend (currently absent).
2. A mechanism to exchange a Firebase ID token for a Supabase session (custom JWT or token exchange endpoint).
3. RLS policies that accept Firebase ID token claims — which Supabase does not support natively without a custom JWT configuration.

**None of this exists in the current codebase.** The current design assumes all active customers have been migrated to Supabase Auth.

---

## 7. Summary

| Requirement | Status |
|---|---|
| New Supabase Auth customers can save Gratitude | ✅ Works after migration `202612130001` |
| Migrated Firebase customers can save Gratitude | ✅ Works after migration `202612130001` |
| Unmigrated Firebase customers can save Gratitude | ❌ Not possible — no login path exists |
| RLS correctly scopes data to owner | ✅ Yes, via `customer_id = auth.uid()` |
| `auth.uid()` ever returns a Firebase UID | ❌ Never — it is always a Supabase UUID |
| `gratitude_setup.sql` is correct for both groups | ✅ Yes — dual-identity policies are correct |

---

## 8. No SQL changes required

`gratitude_setup.sql` is correct as written. The dual-identity RLS policies handle both migrated and new customers. No Firebase-specific RLS is needed or possible without a custom JWT configuration that does not exist in this project.
