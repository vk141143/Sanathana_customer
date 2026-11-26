# XP Deployment Approvals

## What this file is

`server/sadhanaXp/adapters.ts` contains `deploymentApprovals`, which is currently an empty object `{}`.
This is the **only remaining blocker** for Meditation and Japa XP after the database activation steps are complete.

No environment flag can approve an adapter. The approval must be a code change reviewed and deployed by you.

---

## Prerequisites before setting approvals

All of the following must be true before you set an approval:

1. `supabase/migrations/202611170001_customer_xp.sql` has been executed in your Supabase project.
2. `supabase/migrations/202612010001_xp_customer_activation.sql` steps 5–8 have been completed (configuration published, awards enabled).
3. At least one `sadhana_practices` row exists with `category = 'meditation'` and `is_active = true`.
4. At least one `sadhana_practices` row exists with `category = 'japa'` and `is_active = true`.
5. The `verifierVersion` in the approval **exactly matches** the `verifierVersion` in the published configuration document.
6. The `cutover` date is set to a date **before** any sessions you want to reward, but **after** any legacy sessions that may have already been rewarded via the old system.

---

## Values to set in `server/sadhanaXp/adapters.ts`

Replace the empty `deploymentApprovals` with:

```typescript
export const deploymentApprovals: Approvals = Object.freeze({
  meditation: {
    verifierVersion: 'v1-meditation-2026',
    catalogAuditReference: 'sadhana_practices.id verified against meditation category 2026-12-01',
    identityAuditReference: 'user_meditation_sessions.firebase_uid verified against public.users 2026-12-01',
    reconciliationReference: 'Legacy xp_awarded=0 and sadhana_synced=false guard confirmed 2026-12-01',
    cutover: '2026-12-01T00:00:00Z',  // Sessions completed AFTER this date are eligible
    practiceMappings: {
      // Map each meditation_practices.id to its sadhana_practices.id
      // Format: '<meditation_practice_uuid>': '<sadhana_practice_uuid>'
      // Get these UUIDs from your Supabase database:
      //   SELECT mp.id as meditation_practice_id, sp.id as sadhana_practice_id
      //   FROM meditation_practices mp, sadhana_practices sp
      //   WHERE sp.category = 'meditation' AND sp.is_active = true
      //   LIMIT 10;
      // Then add each pair here:
      '<meditation_practice_uuid>': '<sadhana_practice_uuid>',
    },
  },
  japa: {
    verifierVersion: 'v1-japa-2026',
    catalogAuditReference: 'sadhana_practices.id verified against japa category 2026-12-01',
    identityAuditReference: 'chant_sessions.user_id via chant_identities.firebase_uid verified 2026-12-01',
    reconciliationReference: 'No prior japa XP awards in legacy sadhana_practice_log confirmed 2026-12-01',
    cutover: '2026-12-01T00:00:00Z',  // Sessions completed AFTER this date are eligible
    practiceMappings: {
      // Map each chants.id to its sadhana_practices.id
      // Format: '<chant_uuid>': '<sadhana_practice_uuid>'
      // Get these UUIDs from your Supabase database:
      //   SELECT c.id as chant_id, sp.id as sadhana_practice_id
      //   FROM chants c, sadhana_practices sp
      //   WHERE sp.category = 'japa' AND sp.is_active = true
      //   LIMIT 10;
      // Then add each pair here:
      '<chant_uuid>': '<sadhana_practice_uuid>',
    },
  },
});
```

---

## How to get the practice mapping UUIDs

Run these queries in your Supabase SQL editor:

### Meditation practice mappings
```sql
SELECT
  mp.id AS meditation_practice_id,
  mp.name AS meditation_practice_name,
  sp.id AS sadhana_practice_id,
  sp.name AS sadhana_practice_name
FROM public.meditation_practices mp
CROSS JOIN public.sadhana_practices sp
WHERE sp.category = 'meditation'
  AND sp.is_active = true
  AND sp.archived_at IS NULL
ORDER BY mp.name;
```

### Japa (chant) practice mappings
```sql
SELECT
  c.id AS chant_id,
  c.title AS chant_title,
  sp.id AS sadhana_practice_id,
  sp.name AS sadhana_practice_name
FROM public.chants c
CROSS JOIN public.sadhana_practices sp
WHERE sp.category = 'japa'
  AND sp.is_active = true
  AND sp.archived_at IS NULL
  AND c.status = 'published'
ORDER BY c.title;
```

---

## verifierVersion must match the published configuration

The `verifierVersion` in the approval object must exactly match the `verifierVersion` in the published
`sadhana_xp.configurations` document for the same category.

If you used `'v1-meditation-2026'` in the configuration document (step 5 of the activation migration),
use `'v1-meditation-2026'` here too.

---

## Environment variables required

Set these in your deployment environment (Render, Netlify, or local `.env.local`):

```
SADHANA_XP_API_ENABLED=true
SUPABASE_URL=https://<your-project>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
SUPABASE_ANON_KEY=<anon-key>
FIREBASE_PROJECT_ID=<your-firebase-project-id>
```

And in the frontend `.env.local`:

```
VITE_CUSTOMER_XP_ENABLED=true
```

---

## Practices that remain blocked

| Practice | Reason | What is needed |
|---|---|---|
| Mantra | `customer_sadhana_practice_sessions.audio_completed` is client-writable | A server-side audio completion webhook or signed completion token |
| Gratitude | `submitted_entries` is client-writable | A server-side entry validation endpoint |
| Scripture Reading | No trusted reading completion attestation | A server-side reading completion verifier |

Do not add these to `deploymentApprovals` until their server-side verifiers are implemented.
