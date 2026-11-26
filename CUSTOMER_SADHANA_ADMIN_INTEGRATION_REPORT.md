# Customer Sadhana / Admin Integration Report

## Summary

The Customer application reads published practices from `public.sadhana_practices` and dispatches them through the existing Meditation, Japa/Mantra, Gratitude, and Scripture Reader experiences. The catalogue groups practices by the five stored category values, suppresses duplicate IDs, validates numeric targets against the Admin limits, and resolves cover images from the configured cover or image media URL. All five category render paths are present and have local contract coverage; live production currently exposes one Meditation and one Japa practice.

The Admin implementation was inspected at `../devotiona_admin-main/devotiona_admin-main`. Its typed category configuration and validation code define the mapping below. No Admin code, database schema, RLS policy, publication rule, or progress table was changed.

## Meditation 503 remediation

The previous `MeditationView` loaded its practice list from `GET /api/meditation/library`, although the Sadhana dashboard already reads the Admin catalogue directly. `meditationApi.getLibrary()` now delegates to the category-filtered shared Sadhana catalogue query. The query reads `public.sadhana_practices`, filters `category = 'meditation'`, `is_active = true`, and `archived_at IS NULL`, and uses the existing RLS-visible records. It selects the `PRACTICE_COLUMNS` contract listed in `src/services/sadhana/practiceCatalog.ts`; category-specific localized meaning/instructions continue to be resolved from `category_config.localized_content` by `getMeditationConfig`. The component now keeps catalogue and history failures independent, so a failed private history load does not hide a successful public catalogue load. Empty categories remain a successful empty result.

The exact catalogue select list is `id`, `name`, `slug`, `subtitle`, `description`, `category`, `instructions`, `difficulty`, `practice_mode`, `target_type`, `target_count`, `target_unit`, `duration_minutes`, `completion_rule`, `time_of_day`, `is_featured`, `benefits`, `tags`, `category_config`, `cover_image_url`, `guided_audio_url`, `ambient_audio_url`, `media_type`, `media_url`, `meditation_category_id`, `display_order`, `is_active`, and `archived_at`. No legacy Meditation CMS tables or unverified columns are queried.

The private history and state-changing operations are **not** moved into browser Supabase queries: the repository has no DDL/grants/RLS policy for `user_meditation_sessions`, `user_meditation_preferences`, or `user_meditation_reflections`, and the session action depends on the privileged `meditation_session_action` RPC. The existing Firebase Admin verification and owner-filtered service-role operations are retained inside a Netlify Function, matching the site's static Netlify deployment; a rewrite sends `/api/meditation/*` to that function. This is serverless, not a persistent Express server. The existing API page contract remains `?page=N`, 20 rows per page, ordered newest first. Firebase UID comes only from the verified bearer token, never a request-supplied user ID.

**Confirmed local 503 cause:** `.env.local` has the public Supabase URL/anon key and Firebase project ID but no `SUPABASE_SERVICE_ROLE_KEY`. `meditationConfigurationIssue()` explicitly returns 503 when the service key is missing. The production Netlify rewrite/function did not previously exist either. Configure `SUPABASE_SERVICE_ROLE_KEY` as a server-only Netlify Function environment variable (never `VITE_`); also configure `VITE_SUPABASE_URL` and `FIREBASE_PROJECT_ID` for the function runtime. The key is not present in the repository and was not exposed or added. The function therefore still requires correct deployment configuration before hosted private history/session actions can be verified.

No migration or database change is required for this routing/catalogue fix. Direct private history access was deliberately not enabled because the checked-in SQL defines `sadhana_progress.user_id` as a Supabase `auth.users` UUID, while the existing router filters `sadhana_progress.firebase_uid`; the live private-table schema and RLS policies are unavailable in this repository. A Firebase third-party JWT being accepted by Supabase does not by itself prove safe owner policies on these legacy tables.

Read-only production verification against `yzsfbxvygvxcbyipjzjo` found **one active, non-archived Customer-visible Meditation practice**. Its title, description, instructions, difficulty, and duration/target fields are populated; `category_config` contains the existing meditation guidance keys and `localized_content` for `en` and `te`. The cover field contains an HTTP(S) URL; guided audio, ambient audio, and fallback media URLs are absent. This confirms the published catalogue row is returned by the Customer query; it does not verify playback or private session writes. Inactive and archived totals remain hidden by Customer RLS.

## Existing Customer implementation discovered

- **Catalogue and landing page:** `src/components/SadhanaTracker.tsx` renders `SadhanaPracticesView`; `src/services/sadhana/practiceCatalog.ts` selects and normalizes Sadhana records. The landing page now displays the five stored categories separately and reports empty categories when other practices exist.
- **Meditation:** `src/components/MeditationView.tsx` receives the selected Sadhana practice. The shared catalogue loads it directly; `server/meditationRouter.ts` verifies the active practice on session start and uses the existing session/progress logic through the Netlify Function.
- **Japa and Mantra:** `src/components/chant/ChantExperienceContent.tsx` uses `src/lib/practiceChantCatalog.ts` to list active Admin Japa/Mantra records. The separate `chants` catalogue and its saved sessions remain separate and unchanged.
- **Gratitude:** `src/components/GratitudeModal.tsx` and the app's existing journal storage retain historical entries. The practice-session reflection is visit-local and does not replace the journal.
- **Scripture Reading:** `src/services/sadhana/practiceReading.ts` resolves an Admin reference through `src/lib/scriptureLibrary.ts`, then opens the existing `src/components/ScriptureReader.tsx`. Existing bookmarks and reading-progress callbacks remain in place.
- **Progress and streaks:** Existing overview, meditation history, Japa history, daily progress, XP, and streak code was not modified.

## Files changed

- `src/services/sadhana/practiceCatalog.ts`
- `src/components/SadhanaPracticesView.tsx`
- `src/components/sadhana/SadhanaPracticeCard.tsx`
- `src/components/MeditationView.tsx`
- `src/lib/practiceChantCatalog.ts`
- `src/services/sadhana/practiceSessions.ts`
- `supabase/migrations/202611080001_customer_sadhana_practice_sessions.sql` (proposed; unapplied)
- `netlify/functions/meditation.ts`
- `netlify.toml`
- `.env.example`
- `server/meditationRouter.ts`
- `src/services/meditationApi.ts`
- `tests/meditationApi.test.ts`
- `tests/meditationFunction.test.ts`
- `tests/meditationRouter.test.ts`
- `tests/sadhanaNavigation.test.tsx`
- `tests/sadhanaPractices.test.ts`
- `tests/practiceChantCatalog.test.ts`
- `tests/practiceSessions.test.ts`
- `tests/practiceSessionsRls.test.ts`
- `package.json`
- `package-lock.json`
- `SUPABASE_DIRECT_ACCESS_AUDIT.md`
- `CUSTOMER_SADHANA_ADMIN_INTEGRATION_REPORT.md`
- `src/lib/chant.ts`
- `tests/chant.test.ts`

## Category implementation status and Admin field mapping

The Admin source defines `SadhanaLocalizedText` as `meaning` and `instructions` only. `localized_content` is an object keyed by `en`, `te`, `hi`, `kn`, `ta`, or `ml`; each value may contain those two text fields.

| Category | `category_config` keys from Admin source | Customer mapping |
|---|---|---|
| Meditation | `meditation_style`, `is_guided`, `breathing_guidance`, `begin_instructions`, `end_instructions`, `localized_content` | `getMeditationConfig` maps style/mode and duration; the existing Meditation view renders breathing and beginning/ending guidance, meaning, instructions, and configured audio. |
| Japa | `mantra_name`, `mantra_text`, `transliteration`, `meaning`, `count_preset`, `counter_enabled`, `mala_counter`, `counter_instructions`, `localized_content` | Existing Japa practice catalogue/counter reads the original text, transliteration, meaning, translations, counter enablement, configured count preset, mala option, and instructions. The ordinary target remains independent of the repetition preset. |
| Mantra | `mantra_name`, `mantra_text`, `transliteration`, `meaning`, `localized_content` | Existing practice content and audio presentation use those fields. Repetition/duration targets and completion rules come from the common table columns. |
| Gratitude | `prompts`, `allow_personal_reflection`, `localized_content` | The practice view renders validated prompts and respects the reflection setting; common instructions, duration/entry targets, benefits, and completion fields remain in use. Existing journal entries are not replaced. |
| Scripture Reading | `scripture_id`, `scripture_name`, `chapter_id`, `chapter_number`, `start_verse`, `end_verse`, `localized_content` | The practice resolver uses the existing published scripture/chapter/sloka catalogue and passes the selected verses to the existing reader. No second scripture catalogue is introduced. |

Common fields map as follows: `name`, `subtitle`, `description`, and `instructions` to catalogue/session text; `target_type`, `target_count`, `target_unit`, `duration_minutes`, `practice_mode`, and `completion_rule` to existing target/session logic; `benefits` and `tags` to existing presentation; and `display_order` to catalogue order. Japa presets are bounded by the Admin's maximum of 100,000, and common duration values by its 1,440-minute maximum.

| Category | Customer UI / session path | Live status |
|---|---|---|
| Meditation | Catalogue card → `MeditationView` → existing authenticated Meditation session API. Style, mode, beginning/ending guidance, breathing guidance, meaning/instructions, duration, media and benefits use the Admin record. Session history uses the selected Admin `practice_id`. | One active published row; the direct Customer catalogue query returned it. Usable config and localized content are present. Cover URL exists; audio URLs are absent. Private history/session operations need the deployed Netlify function and server secrets. |
| Japa | Catalogue card → `ChantExperienceContent` practice detail/counter/audio, with the separate saved `chants` catalogue still distinct. The `count_preset`/counter/mala fields and original mantra data are used. | One active, unarchived, visible row; its configuration is usable and mapped to the Japa detail/counter. The row has no media URL. |
| Mantra | Catalogue card → `ChantExperienceContent` practice detail/audio, with common target and completion fields used by the Customer session. | No live visible record; UI/config path has local tests, not live verification. |
| Gratitude | Catalogue card → `PracticeSession` prompts, instructions and entry target; the existing journal opens through its existing app callback and retains entries. | No live visible record; UI/config path has local tests, not live verification. |
| Scripture Reading | Catalogue card → resolve configured reference through the published catalogue → existing `ScriptureReader`; progress/bookmark callbacks remain unchanged. | No live visible record; UI/config path has local tests, not live verification. |

Empty categories display a category-specific empty state when any other published category has rows; if all five have no visible rows, the existing catalogue-wide empty state is shown.

### Translation limits in the Admin contract

The Customer resolves `localized_content.meaning` and `.instructions` in the selected supported language, then English, then the existing base field. This fallback is used by both the shared practice presentation and the separate Japa/Mantra practice presentation. A selected-language field is marked localized only when that language actually has a non-empty value. Sanskrit mantra/sloka text is kept as authored.

Admin's actual type and validator do **not** define translated title, subtitle, description, reflection prompts, benefits, or arbitrary category-content keys. Those fields remain language-independent base values. No translation keys or translations were fabricated, and raw JSON is not rendered. Extending translated fields requires a separate compatible Admin contract change.

## Catalogue queries and publication behavior

- The shared Customer catalogue selects only the verified `sadhana_practices` columns: `id`, `name`, `slug`, `subtitle`, `description`, `category`, `instructions`, `difficulty`, `practice_mode`, `target_type`, `target_count`, `target_unit`, `duration_minutes`, `completion_rule`, `time_of_day`, `is_featured`, `benefits`, `tags`, `category_config`, `cover_image_url`, `guided_audio_url`, `ambient_audio_url`, `media_type`, `media_url`, `meditation_category_id`, `display_order`, `is_active`, and `archived_at`.
- It filters with `is_active = true` and `archived_at IS NULL`, orders by `display_order` and `name`, and groups using the exact stored values: `meditation`, `japa`, `mantra`, `gratitude`, `scripture_reading`.
- The Japa/Mantra catalogue adds `created_at` and `updated_at`, filters the same publication fields, and restricts categories to `japa` and `mantra`.
- Duplicate practice IDs are removed before display. Concurrent shared-catalogue fetches are coalesced; errors continue to use the existing retry UI.

## Media handling and live verification

`getPracticeCoverImage` prefers `cover_image_url` and falls back to `media_url` only when `media_type` is `image` and the URL is HTTP(S). The catalogue card, practice detail, Meditation view, and Japa/Mantra artwork use this resolver. Broken detail images are hidden or replaced by the existing category artwork. Audio continues to use `guided_audio_url`, `ambient_audio_url`, and the existing audio `media_url` fallback with `preload="none"`; no upload or credential path was added.

Live media verification: the only visible production row (Japa) has null `cover_image_url`, `media_url`, `guided_audio_url`, and `ambient_audio_url`. There are consequently no live image/audio URLs to HEAD-check or play in a browser. The four empty categories have no media-bearing rows to inspect. Local tests verify media URL selection, safe URL filtering, image fallback, and audio element/error-event handling; these are not proof of live browser playback.

## Progress preservation

### Persistence audit

| Existing store | What it safely persists | Can it store Admin practice progress as-is? |
|---|---|---|
| `sadhana_progress` / `sadhana_practice_log` in `sadhana_progress.sql` | Aggregate XP, streaks, category totals and generic events. RLS uses Supabase `auth.uid()` against `auth.users`; the Customer signs in with Firebase. The log has no definition ID, session state, idempotency key or private reflection. | No. Reusing it would misidentify Firebase customers or alter aggregate completion/reward semantics. It is not changed. |
| `user_meditation_sessions` and `user_meditation_reflections` | The Customer Firebase-verified `/api/meditation` routes use Firebase UID ownership checks and the existing server-only Supabase client. They already receive the Admin practice ID and store meditation duration/status/session type/reflection without using browser service credentials. | Reused for Meditation; no second meditation session history was added. The sibling Admin migration references a different `meditation_practices` catalog and uses a different session schema/status contract, so deployed Customer table/RPC compatibility still requires an authorized live schema check. |
| `chant_sessions` | Secure server API sessions for the separate legacy `chants` catalogue; references `chant_id` and a private `chant_identities` row. RLS is server-only. | No. Admin Japa/Mantra IDs are from `sadhana_practices`; mapping them to `chants.id` would be incorrect. |
| Gratitude journal in `sanatana_user` localStorage | Existing profile-level entries without a Sadhana practice identity. | Kept intact, but cannot provide server-backed per-practice reflection history. New submitted Admin-practice reflections are stored separately and remain visible in their practice session. |
| Scripture bookmarks/reading progress in `sanatana_user` localStorage | Existing reader bookmarks and last-reading progress. | Kept intact. The new session row adds the Admin practice ID plus configured reference and latest reading progress; it does not migrate or replace reader bookmarks/progress. |
| `public.users` | Firebase UID mapping and profile. Its existing policies/grants are broad and unsuitable as the sole private-session authorization mechanism. | Used only as the FK target for customer identity; session RLS independently checks the verified token subject. |

### Implemented session storage (migration pending review)

Non-meditation Admin sessions now use `src/services/sadhana/practiceSessions.ts`, a dedicated Supabase client that forwards the current Firebase ID token as the Supabase third-party auth token. The user confirmed Firebase third-party auth is enabled for the project. The browser never receives or uses a service-role key. Reads, writes and session restoration filter by Firebase UID, practice UUID and category; RLS independently checks the signed JWT `sub` against the row owner. A retry key prevents duplicate session starts; a partial unique index allows only one in-progress session for a user/practice. The latest state is restored on reopening, and prior sessions can be browsed in pages of 20, including the saved reflection entries for Gratitude. A user can explicitly start a new session.

The proposed migration is [202611080001_customer_sadhana_practice_sessions.sql](</C:/Users/vishn/Desktop/Frelance/personal/Sanathana_app/app/sanatana/supabase/migrations/202611080001_customer_sadhana_practice_sessions.sql>). It creates sessions for Japa, Mantra, Gratitude and Scripture Reading; fields preserve elapsed duration, repetition and mala counts, audio/manual completion, submitted reflections, configured scripture reference and latest reading progress. `practice_id` is an FK to `public.sadhana_practices(id)`; `firebase_uid` references `public.users(firebase_uid)`. A trigger verifies the practice category and requires active/unarchived definitions for new sessions, while allowing an existing session to finish after a practice is archived. Identity fields are immutable. There is no customer DELETE grant/policy.

RLS policies permit only authenticated Firebase third-party JWTs whose `sub` exactly matches `firebase_uid`; they apply to SELECT, INSERT and UPDATE. The authenticated role is granted only those operations. Anonymous/public access is revoked. This uses the Supabase Firebase provider configuration confirmed by the user; token-to-policy behavior has been exercised in PGlite with a test JWT claim, not yet against the actual hosted project.

Meditation session creation, history, versioned actions, preferences, and reflections remain on the existing Firebase-verified service contract, now served by the Netlify Function in production rather than requiring a continuously running Express server. It retains the existing `user_meditation_sessions` history and `meditation_session_action` RPC and does not create duplicate session records. Deployed private schema/RPC compatibility is still unverified because the required server secret is absent locally and the table/RPC DDL is not checked in.

Compatibility: the proposed migration is additive. It does not update/delete/backfill any existing rows, reset progress, or change `sadhana_progress`, `sadhana_practice_log`, milestones, meditation history, Chant sessions, Gratitude journal, Scripture bookmarks/reading progress, XP or streak logic. Old profile entries cannot be retroactively assigned to an Admin practice ID and are left unchanged. New non-meditation practice sessions do not award XP or modify streaks; existing completion and reward calculations remain unchanged.

Rollback: first disable the new session UI writes and export/retain any sessions created after migration. After explicit review and approval, dropping `customer_sadhana_practice_sessions` and its guard function removes only the new Admin-practice session history. No existing aggregate/session/profile table should be dropped or reset. The migration has **not** been applied to production.

## Verification

### Local verification

- Focused Sadhana/Meditation/session tests: **35 passed, 0 failed**.
- Full `npm test`: **142 passed, 5 failed** (147 total). All five failures are confined to untouched `tests/festivalData.test.ts` / Festival code: (1) list mapping expected `['one']`, received `['one', 'two']` at line 195; (2) media fallback expected `'fallback'`, received `undefined` at line 260; (3) list query test threw `TypeError: query(...).range is not a function` at `src/lib/festivalData.ts:225`; (4) permission-error test received that same TypeError instead of `/permission denied/` at test line 295; and (5) detail fetch threw the same missing-`.range` TypeError at test line 309. Festival code and tests were not changed.
- `npm run build`: **passed**; existing bundle/import warnings remain.
- Netlify Meditation Function bundle check: **passed**.
- `npm run lint` (`tsc --noEmit`): **failed on five existing diagnostics outside this request's routing changes**: `ContactView.tsx:167` (`focusRingColor` style property) and four missing `DailyProgress`/`SadhanaProgress`/`PracticeResult` properties in `SadhanaProgressEngine.ts` at lines 131, 226, 316, and 414.
- `git -c core.whitespace=cr-at-eol diff --check`: passed.

### Read-only live verification (project `yzsfbxvygvxcbyipjzjo`)

The configured Customer anon client ran read-only queries against `public.sadhana_practices` using the category and publication filters. It returned two rows across all five categories: one Meditation and one Japa. The Admin migration 017 public-read RLS policy is `is_active = true AND archived_at IS NULL`, so inactive and archived rows are intentionally invisible to this client. Accordingly, **active and Customer-visible counts below are exact for the public Customer contract; total and archived counts cannot be determined with these credentials**. No attempt was made to bypass RLS or use service-role credentials.

| Category | Total production rows | Active | Archived | Customer query visible | Visible record has usable config? | UI path |
|---|---:|---:|---:|---:|---|---|
| Meditation | At least 1; exact total unknown | 1 | Unknown | 1 | Yes — title, instructions, duration/target, meditation guidance and `en`/`te` localized content present | Implemented; one live catalogue row; private session path requires serverless secrets |
| Japa | At least 1; exact total unknown | 1 | Unknown | 1 | Yes — required mantra/counter fields and all six meaning/instruction languages present | Live-config row maps to catalogue/detail/counter; no media configured |
| Mantra | Unknown (RLS-hidden rows excluded) | 0 | Unknown | 0 | N/A — no visible row | Implemented; no live record |
| Gratitude | Unknown (RLS-hidden rows excluded) | 0 | Unknown | 0 | N/A — no visible row | Implemented; no live record |
| Scripture Reading | Unknown (RLS-hidden rows excluded) | 0 | Unknown | 0 | N/A — no visible row | Implemented; no live record |

The visible production rows are one Meditation and one Japa; Mantra, Gratitude, and Scripture Reading have zero Customer-visible active rows. The Meditation record has the existing style/guidance/localized-content keys (`en`, `te`), a configured cover URL that returned HTTP 200 with `image/png` on a read-only HEAD request, and no guided, ambient, or fallback audio URL. Browser playback was not testable because no audio is configured. The sole Japa record is `Hare Krishna Maha Mantra Japa` (`d372156c-e861-47cb-bc94-3a55849efeb2`). Its usable configuration includes `mantra_name`, `mantra_text`, `transliteration`, `meaning`, `count_preset: 108`, `counter_enabled: true`, `mala_counter: true`, `counter_instructions`, and `localized_content` for `en`, `hi`, `kn`, `ml`, `ta`, and `te`. Its table target is a 15-minute timer, separate from the configured 108-repetition preset. All four Japa media URL columns are null. No production record was changed. The Admin live-verification script was not run because it creates and edits production fixtures.

## Remaining blockers

1. RLS prevents the Customer anon client from counting inactive/archived records; obtaining those totals requires an explicitly authorized admin read-only path. Active public counts and customer visibility are reported above.
2. No live rows exist in three categories as visible to Customer, so their live media/configuration cannot be verified even though their local UI paths are implemented.
3. Admin translations cover only `meaning` and `instructions`; translated titles, descriptions and prompts require a separate Admin contract enhancement.
4. Persistent per-Admin-practice non-meditation sessions are implemented in the Customer client but require review and application of the proposed migration before they can work against the database. Persistence, refresh/login restore, and cross-user isolation have only been simulated locally; they have not been verified against the actual Supabase project. Nothing was applied.
5. Existing Meditation session storage/RPC has a schema mismatch between the checked-in Admin migration and Customer runtime, already documented in the repo audit; live persistence must be resolved separately.
6. Configure `SUPABASE_SERVICE_ROLE_KEY` and `FIREBASE_PROJECT_ID` in the Netlify Functions runtime (alongside the project URL). The local environment check confirmed the service-role key is currently absent; private history and session operations therefore remain unverified until deployed with the secret.
7. The unrelated full-suite Festival failures and existing TypeScript diagnostics remain.
