# Spiritual Growth System — SQL Review Document

Migration file: `supabase/migrations/202612100001_spiritual_growth_system.sql`

---

## 1. Existing Tables Reused

| Table | How reused |
|---|---|
| `public.users` | Identity anchor — `firebase_uid` FK for all new tables |
| `public.sadhana_progress` | Non-XP columns (`current_streak`, `longest_streak`, `total_meditation_sessions`, `total_meditation_minutes`, `total_japa_count`, `total_mantra_sessions`, `total_audio_minutes`, `total_gratitude_entries`) read by `SpiritualGrowthPanel` and milestone checks |
| `public.customer_sadhana_practice_sessions` | Practice history for streaks, milestone eligibility, and dashboard category cards |
| `public.user_meditation_sessions` | Meditation session history for streaks and milestone eligibility |
| `public.chant_sessions` + `public.chant_identities` | Japa session history via existing `useSadhanaOverview` |
| `sadhana_xp.daily` | Daily completion records — used by server-side journey completion and milestone verification |
| `sadhana_xp.unlocks` | Existing achievement records — displayed in `ConfirmedMilestones` and `SpiritualProgressDashboard` |
| `public.user_meditation_reflections` | Existing session-scoped reflections — NOT replaced; the new `spiritual_reflections` table is date-scoped and standalone |

**Why `user_meditation_reflections` was not reused for daily reflections:**
It has a `UNIQUE` constraint on `session_id` and requires a meditation session FK. Daily spiritual reflections are not tied to a session. A separate table avoids forcing a fake session record.

---

## 2. New Tables Proposed

### `public.spiritual_reflections`
**Purpose:** Private daily spiritual journal entries (mind state, gratitude, practice insight, tomorrow's intention).
**Why new:** `user_meditation_reflections` is session-scoped with a mandatory `session_id` FK. Daily reflections are date-scoped and standalone.
**Identity:** `firebase_uid` → `public.users(firebase_uid)`.
**Uniqueness:** `UNIQUE (firebase_uid, reflection_date)` — one reflection per user per day.

### `public.spiritual_milestone_awards`
**Purpose:** Activity-based spiritual milestones (no XP, no levels). Awarded server-side only.
**Why new:** `sadhana_milestones` only stores `streak_days` (integer). The new system needs named milestones with evidence kinds and values. `sadhana_xp.unlocks` is XP-configuration-dependent and admin-controlled.
**Identity:** `firebase_uid` → `public.users(firebase_uid)`.
**Uniqueness:** `UNIQUE (firebase_uid, milestone_code)` — prevents duplicate awards.
**Security:** No browser INSERT/UPDATE. Awards via `SECURITY DEFINER` function callable only by `service_role`.

### `public.sadhana_journeys`
**Purpose:** 108-day personal Sadhana journey tracking.
**Why new:** No existing table tracks a bounded 108-day journey with start date, timezone, and completion status.
**Identity:** `firebase_uid` → `public.users(firebase_uid)`.
**Uniqueness:** Partial unique index `WHERE status = 'active'` — one active journey per user.
**Security:** Clients can INSERT (start a journey) and SELECT. Completion is server-side only via `complete_sadhana_journey()`.

### `public.spiritual_journey_events`
**Purpose:** Chronological personal journey timeline (first meditation, first Sadhana day, streak milestones, etc.).
**Why new:** No existing table records first-occurrence events with timestamps for a personal timeline.
**Identity:** `firebase_uid` → `public.users(firebase_uid)`.
**Uniqueness:** `UNIQUE (firebase_uid, event_type)` — each first-occurrence event is recorded once.
**Security:** No browser writes. Events recorded via `SECURITY DEFINER` function callable only by `service_role`.

---

## 3. New Columns Proposed

None. All new data is in new tables. Existing XP columns in `sadhana_progress` (`current_xp`, `level_number`, `level_name`, `today_xp`, `total_xp`, `highest_level`, `available_freezes`, `used_freezes`, `last_freeze_date`) are left in place — they are still written by `finalize_customer_sadhana_xp` on the server side and must not be dropped until that function is retired.

---

## 4. Indexes and Constraints

| Table | Index / Constraint | Purpose |
|---|---|---|
| `spiritual_reflections` | `UNIQUE (firebase_uid, reflection_date)` | One reflection per user per day |
| `spiritual_reflections` | `INDEX (firebase_uid, reflection_date DESC)` | Efficient history queries |
| `spiritual_milestone_awards` | `UNIQUE (firebase_uid, milestone_code)` | Prevent duplicate milestone awards |
| `spiritual_milestone_awards` | `INDEX (firebase_uid, achieved_at DESC)` | Efficient milestone listing |
| `sadhana_journeys` | `UNIQUE INDEX WHERE status = 'active'` | One active journey per user |
| `sadhana_journeys` | `INDEX (firebase_uid, started_at DESC)` | Efficient journey history |
| `spiritual_journey_events` | `UNIQUE (firebase_uid, event_type)` | One first-occurrence event per type per user |
| `spiritual_journey_events` | `INDEX (firebase_uid, event_date ASC)` | Chronological timeline queries |

---

## 5. RLS Policy Requirements

All new tables use `ENABLE ROW LEVEL SECURITY` with `REVOKE ALL` as the default deny.

| Table | Authenticated grants | Policy |
|---|---|---|
| `spiritual_reflections` | SELECT, INSERT, UPDATE | `firebase_uid = auth.jwt() ->> 'sub'` |
| `spiritual_milestone_awards` | SELECT only | `firebase_uid = auth.jwt() ->> 'sub'` |
| `sadhana_journeys` | SELECT, INSERT | `firebase_uid = auth.jwt() ->> 'sub'` |
| `spiritual_journey_events` | SELECT only | `firebase_uid = auth.jwt() ->> 'sub'` |

**Identity note:** All policies use `auth.jwt() ->> 'sub'` which is the Firebase UID (text). This matches the existing pattern in `customer_sadhana_practice_sessions`. Never cast to UUID.

**Write restriction:** `spiritual_milestone_awards` and `spiritual_journey_events` have no INSERT/UPDATE grants for `authenticated`. All writes go through `SECURITY DEFINER` functions callable only by `service_role`. This prevents browser-side fabrication of milestones or timeline events.

---

## 6. Data Preservation Strategy

- No existing tables are modified.
- No existing columns are dropped.
- No existing RLS policies are changed.
- No existing functions are replaced (new functions use `CREATE OR REPLACE` only for the new guard/award functions).
- XP columns in `sadhana_progress` remain in place and continue to be written by `finalize_customer_sadhana_xp`.
- `sadhana_milestones` (streak-based) is preserved and not replaced.
- `sadhana_xp.unlocks` (XP-based achievements) is preserved and still displayed in the confirmed milestones view.
- All existing customer records, sessions, and progress data are untouched.

---

## 7. Manual Execution Order

1. Verify you are connected to the correct Supabase project.
2. Run the full migration in a single transaction:
   ```sql
   -- Copy contents of 202612100001_spiritual_growth_system.sql
   -- and execute in Supabase SQL editor
   ```
3. Verify tables exist:
   ```sql
   SELECT table_name FROM information_schema.tables
   WHERE table_schema = 'public'
   AND table_name IN (
     'spiritual_reflections', 'spiritual_milestone_awards',
     'sadhana_journeys', 'spiritual_journey_events'
   );
   ```
4. Verify RLS is enabled:
   ```sql
   SELECT tablename, rowsecurity FROM pg_tables
   WHERE schemaname = 'public'
   AND tablename IN (
     'spiritual_reflections', 'spiritual_milestone_awards',
     'sadhana_journeys', 'spiritual_journey_events'
   );
   ```
5. Verify functions exist:
   ```sql
   SELECT routine_name FROM information_schema.routines
   WHERE routine_schema = 'public'
   AND routine_name IN (
     'guard_spiritual_reflection', 'award_spiritual_milestone',
     'guard_sadhana_journey', 'complete_sadhana_journey',
     'record_spiritual_journey_event'
   );
   ```
6. Test RLS by signing in as a customer and verifying they cannot read another user's reflections.

---

## 8. Rollback Considerations

To roll back this migration (before any data is written):

```sql
BEGIN;
DROP TABLE IF EXISTS public.spiritual_journey_events;
DROP TABLE IF EXISTS public.sadhana_journeys;
DROP TABLE IF EXISTS public.spiritual_milestone_awards;
DROP TABLE IF EXISTS public.spiritual_reflections;
DROP FUNCTION IF EXISTS public.record_spiritual_journey_event(text,text,date,uuid,jsonb);
DROP FUNCTION IF EXISTS public.complete_sadhana_journey(text,uuid,integer);
DROP FUNCTION IF EXISTS public.guard_sadhana_journey();
DROP FUNCTION IF EXISTS public.award_spiritual_milestone(text,text,text,text,text,numeric);
DROP FUNCTION IF EXISTS public.guard_spiritual_reflection();
COMMIT;
```

**After customer data has been written to these tables, rollback requires a data migration plan. Do not drop tables with customer data without a backup.**

No rollback is needed for the frontend changes — the XP UI has been replaced with spiritual growth UI, and the backend XP endpoints remain dormant but intact.

---

## 9. Known Limitations

- `spiritual_milestone_awards` and `spiritual_journey_events` require a backend service (Express route or Netlify function) to call the `SECURITY DEFINER` award/record functions. The frontend currently reads these tables but cannot write to them. Backend integration is a separate implementation phase.
- The 108-day journey `completed_days` counter is not automatically updated. A backend job or trigger reading `sadhana_xp.daily` is needed to increment it.
- `spiritual_reflections` is fully functional from the frontend (SELECT, INSERT, UPDATE via RLS).
- `sadhana_journeys` INSERT is available to authenticated users (to start a journey). The `guard_sadhana_journey` trigger prevents client-side completion.
