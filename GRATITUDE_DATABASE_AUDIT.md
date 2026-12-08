# Gratitude Feature – Database Audit

## 1. Current Implementation

### Two separate Gratitude surfaces

The codebase contains **two distinct Gratitude implementations** that must not be confused:

#### A. `GratitudeExperience.tsx` — fully in-memory, no database
- Standalone React component with its own `GratitudeRecord` interface (`id`, `date`, `answers: [string,string,string]`).
- All state lives in `useState`. Records are lost on unmount.
- The test (`gratitudeExperience.test.tsx`) explicitly asserts that after `root.unmount()` and re-mount, history is empty.
- The test also asserts the bundle does NOT contain `fetchActiveSadhanaPractices` or `practiceSessionStore`.
- **No database reads or writes. No Supabase calls. No localStorage.**
- The completion screen says: *"This reflection is available during this visit."*
- This component is the one opened from `SadhanaTracker` via `onOpenGratitudeModal`.

#### B. `GratitudeModal.tsx` — calls `onSaveGratitude` prop, no direct DB access
- Accepts `onSaveGratitude: (blessing: string) => void | Promise<void>` from parent.
- Shows a footnote: *"These entries do not yet have account-backed XP confirmation."*
- The actual persistence depends entirely on what the parent passes as `onSaveGratitude`.

#### C. `gratitudeExperience.ts` (service layer) — uses `customer_sadhana_practice_sessions`
- Imports `practiceSessionStore` and `fetchActiveSadhanaPractices`.
- Saves gratitude answers as `reflection_entries: string[]` in `customer_sadhana_practice_sessions`.
- Uses `submitted_entries` counter and `status = 'completed'` to mark completion.
- Uses a deterministic `client_session_key` derived from the local date (`gratitudeSessionKey(date)`).
- Reads history via `practiceSessionStore.loadHistory(practice, page)`.
- Queries by `customer_id = auth.uid()` (Supabase Auth UUID).
- This service is **not wired into `GratitudeExperience.tsx`** — it is available for future integration.

### How `SadhanaTracker` tracks Gratitude
- Reads `completedGratitude` from `data.practiceHistory?.gratitude?.sessions` (loaded via `loadCategoryHistory`).
- Counts `submitted_entries` per session for today's total.
- Reads `gratitudeDates` for streak/calendar display.
- Reads `sadhana_progress.today_gratitude_done` as a legacy fallback.
- The `sadhana_progress` table has `total_gratitude_entries integer` and `today_gratitude_done boolean`.

---

## 2. Required Database Tables

### Already exists in `dbschema.md` / migrations

| Table | Relevant columns | Status |
|---|---|---|
| `sadhana_progress` | `today_gratitude_done`, `total_gratitude_entries` | ✅ Exists |
| `sadhana_practice_log` | `practice_type = 'gratitude'` | ✅ Exists |
| `customer_sadhana_practice_sessions` | `category = 'gratitude'`, `reflection_entries`, `submitted_entries` | ✅ Exists (migration `202611080001`) |
| `sadhana_practices` | `category = 'gratitude'` (admin-configured row) | ✅ Table exists; row is admin data |
| `spiritual_reflections` | `gratitude_text` | ✅ Exists |
| `user_meditation_reflections` | `gratitude_text` | ✅ Exists |
| `spiritual_milestone_awards` | `evidence_kind = 'gratitude_entries'`, `streak_category = 'gratitude'` | ✅ Exists |

### Columns queried by `practiceSessions.ts` on `customer_sadhana_practice_sessions`

```
id, firebase_uid, customer_id, practice_id, category, client_session_key, status,
started_at, completed_at, elapsed_seconds, repetition_count, mala_count,
submitted_entries, reflection_entries, audio_progress_seconds, audio_completed,
manually_completed, scripture_reference, reading_progress
```

All of these exist after migrations `202611080001` + `202612130001`.

---

## 3. Missing Schema Objects

### CRITICAL MISMATCH — `customer_id` column

Migration `202611080001` created `customer_sadhana_practice_sessions` with:
- `firebase_uid text NOT NULL` (no `customer_id`)

Migration `202612130001` added:
- `customer_id uuid` (nullable, FK to `public.users(id) ON DELETE CASCADE`)
- Made `firebase_uid` nullable
- Added `customer_sadhana_identity_required` CHECK constraint

**The service layer (`practiceSessions.ts`) queries exclusively by `customer_id = auth.uid()`.**
If migration `202612130001` has NOT been applied, all gratitude saves and loads will fail silently or return empty results.

**Verification query:**
```sql
SELECT column_name, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'customer_sadhana_practice_sessions'
  AND column_name IN ('customer_id', 'firebase_uid');
```

### Missing: No dedicated `gratitude_entries` table

There is no `gratitude_entries`, `gratitude_history`, or `gratitude_progress` table anywhere in the codebase or schema. The feature uses `customer_sadhana_practice_sessions` with `category = 'gratitude'` and stores answers in `reflection_entries text[]`. This is intentional by design.

### Missing: RLS on `customer_sadhana_practice_sessions` for `customer_id`

Migration `202611080001` created policies using `firebase_uid = (auth.jwt() ->> 'sub')`.
Migration `202612130001` replaced them with dual-identity policies (`customer_id = auth.uid() OR firebase_uid = ...`).

**If `202612130001` has not been applied**, the RLS policies do not cover `customer_id`-based rows, meaning new Supabase Auth customers cannot read their own gratitude sessions.

### Missing: Admin-configured `sadhana_practices` row for `category = 'gratitude'`

`gratitudeExperience.ts` calls `fetchActiveSadhanaPractices()` and finds the practice with `category = 'gratitude'`. If no active, non-archived row exists in `sadhana_practices` with `category = 'gratitude'`, the service throws: *"The Gratitude practice is not available right now."*

This is **admin data**, not a migration. It must be inserted manually via the admin panel or a seed script.

---

## 4. RLS Requirements

| Table | Policy needed | Identity column |
|---|---|---|
| `customer_sadhana_practice_sessions` | SELECT/INSERT/UPDATE own rows | `customer_id = auth.uid()` (primary) or `firebase_uid = auth.jwt()->>'sub'` (legacy) |
| `sadhana_progress` | SELECT/UPDATE own row | `user_id = auth.uid()` |
| `sadhana_practice_log` | SELECT own rows | `user_id = auth.uid()` |
| `spiritual_reflections` | SELECT/INSERT/UPDATE own rows | `firebase_uid = auth.jwt()->>'sub'` |

---

## 5. Data Flow

```
User opens Gratitude (GratitudeExperience.tsx)
  → Fully in-memory, no DB
  → On close: data lost

User opens Gratitude via SadhanaPracticesView (service-backed path)
  → gratitudeExperience.ts calls fetchActiveSadhanaPractices()
  → Finds practice with category='gratitude' from sadhana_practices
  → practiceSessionStore.loadOrStart() → INSERT into customer_sadhana_practice_sessions
    (customer_id = auth.uid(), category='gratitude', client_session_key=date-derived UUID)
  → User answers 3 questions
  → practiceSessionStore.save() → UPDATE customer_sadhana_practice_sessions
    SET reflection_entries=[ans1,ans2,ans3], submitted_entries=3, status='completed'
  → SadhanaTracker reads history via loadCategoryHistory('gratitude')
  → Counts submitted_entries for today's total
  → sadhana_progress.today_gratitude_done updated by server-side XP system
```

---

## 6. Findings and Recommendations

1. **`GratitudeExperience.tsx` is intentionally ephemeral.** It is not a bug. The UI explicitly tells users data is session-only. No database migration is needed for this component.

2. **The service-backed path (`gratitudeExperience.ts`) requires migration `202612130001` to be applied** before it will work for Supabase Auth customers. Verify this migration has been executed.

3. **No `gratitude_entries` table is needed.** The design uses `customer_sadhana_practice_sessions` with `reflection_entries text[]`. This is correct and consistent.

4. **An active `sadhana_practices` row with `category = 'gratitude'` must exist** for the service-backed path to work. This is admin data, not a migration concern.

5. **`sadhana_progress.today_gratitude_done` and `total_gratitude_entries`** are updated by the XP/sadhana server-side system, not by the client directly. No additional migration is needed for these columns.
