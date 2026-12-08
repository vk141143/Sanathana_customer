# Meditation unification inspection (before implementation)

## Current customer-side status

This section reflects the current Customer checkout and supersedes older runtime descriptions below where they refer to a live `/api/meditation` session API.

- The Customer Meditation screens read published `sadhana_practices`. They do not currently create or restore meditation sessions; the timer is local to the screen, and `practiceSessionStore` rejects meditation.
- The sibling Admin migration `021_meditation_library.sql` defines active `meditation_categories` with `name`, `slug`, `description`, `icon_url`, `cover_image_url`, and `display_order`, plus public SELECT grants/RLS for active rows. It adds `sadhana_practices.meditation_category_id` as a nullable UUID without a foreign key. The Customer displays a category only when its ID matches an active category row and a published practice's value; it does not infer a relationship from category names.
- That migration defines `user_meditation_sessions` with `active`/`paused` statuses and `planned_duration_seconds`/`elapsed_duration_seconds`, but `practice_id` references the separate `meditation_practices` catalogue. It does not provide a `sadhana_practice_id` mapping. RLS denies `anon` and `authenticated` access; grants are service-role only.
- No Customer meditation session router or Netlify/Edge customer function is present in this checkout. Consequently, private resume data cannot be safely read or changed from the Customer app. Continue Your Journey remains explicitly unavailable; no session records, migrations, or backend behavior were changed.
- A read-only Supabase API schema request returned HTTP 401 in this environment, so the checked-in Admin migration is evidence of the intended schema/policies, not verification of the deployed project.

## Existing flows

- Admin lives in sibling `../devotiona_admin-main/devotiona_admin-main`. `src/views/cms/SadhanaPracticesView.tsx` creates/edits all five categories through `sadhanaPracticeService` and the `sadhana-practices` Edge Function. Existing fields include metadata, behavior/targets, benefits, tags, activation/archive, three media slots and category-specific configuration.
- Meditation JSON already contains `is_guided`, `breathing_guidance`, `begin_instructions`, `end_instructions`, and `localized_content`. The shared translation editor supports en/te/hi/kn/ta/ml meaning and instructions. Empty languages are omitted, but empty individual fields become null. There is no meditation style selector. Client and Edge Function share `sadhanaPracticeValidation.ts`; it validates breathing guidance and guided mode, but not beginning/ending text. PATCH merges behavior with the current record, though category-specific parsing without a category has a validation gap.
- Customer `practiceCatalog.ts` selects active, unarchived `sadhana_practices`, normalizes JSON, resolves localized meaning/instructions and implements completion rules. `SadhanaPracticesView` routes Meditation to `MeditationView`; Japa/Mantra retain recitation, mala and audio controls; Gratitude supports journal/reflections; Scripture resolves catalogue references and opens the reader. Generic visit state is explicitly not persisted.
- `MeditationView` uses the existing authenticated `/api/meditation` router. Its library also queries meditation categories, translations, audio, phases, recommendations and stages. Consequently existing Sadhana JSON instructions and direct ambient URLs are bypassed. Session start/pause/resume/heartbeat/complete/abandon and history/reflections/preferences already use persisted meditation session tables. Opening a practice does not start a session. The current timer automatically requests completion at the selected duration regardless of `completion_rule`; resume does not set the local playing flag.
- Router verifies Firebase tokens and linked users, scopes sessions/history to the verified UID, and invokes `meditation_session_action` for atomic versioned actions. Service credentials are server-only. No definition of this RPC exists in either inspected repository. Admin migration 021 defines a different session shape (`elapsed_duration_seconds`, without the runtime's `version`/`active_duration_seconds`). Live persistence cannot be established from these migrations alone.
- Sadhana weighting, XP, logical-day streaks and milestones live in `SadhanaProgressEngine.ts`, `progressConfig.ts` and existing database logic; these must remain untouched.
- Admin migrations 017–019 define/extend `sadhana_practices` and JSONB. RLS grants public reads only for active/unarchived practices and reserves writes for service role. Admin Edge Functions call `requireAdmin`; uploads use `sadhana-media` signed R2 PUTs with unique keys and `IfNoneMatch: '*'`, then inspect the uploaded object. R2 credentials remain in Edge Function environment variables. Migration 021 adds the separate meditation content/persistence structures; no new content tables are needed.

## Implementation boundaries

Use Sadhana JSON and direct media URLs for Meditation content, preserve the existing session API and progress calculations, and leave all stored records and R2 objects untouched. Add `category_config.meditation_style` only; reuse existing localized content for reviewed text. No database migration is planned. Admin changes must be staged locally before requesting filesystem access to the sibling project.

## Delivery report

### Files changed

Customer repository:

- `src/services/sadhana/meditationConfig.ts`: resolves seven styles, guided/silent behavior, target duration/units, existing direct/legacy media URLs and existing localized presentation.
- `src/services/sadhana/practiceCatalog.ts`: falls back to reviewed English localized text before legacy base text.
- `server/meditationRouter.ts`: the existing library endpoint reads only active, unarchived Meditation rows in `sadhana_practices`; session creation resolves duration and mode from those definitions. Retains the existing response shape, token checks, ownership and versioned persistence RPC. Separate content collections are returned empty; their tables and records are untouched.
- `src/components/MeditationView.tsx`: uses Sadhana guidance, translations, benefits, difficulty, duration and media; silent mode suppresses guided audio; ambient audio is optional and loops. Pause stops audio, resume restores timer state. Only timer-elapsed rules auto-request completion; manual/audio completion requires an explicit action, with audio completion gated on the guided recording ending. A loaded catalogue cannot fall back to a stale initial practice.
- `tests/meditationConfig.test.ts`, `tests/meditationView.test.tsx`, `tests/meditationRouter.test.ts`: configuration, mounted UI and existing API contract regression coverage.
- `package.json`: includes the new tests in the standard suite.
- `docs/meditation-unification.md`: inspection and delivery record.

Sibling admin repository (`../devotiona_admin-main/devotiona_admin-main`), applied with filesystem approval:

- `src/types/sadhanaPractice.ts`: optional style union in `MeditationConfig`.
- `src/views/cms/SadhanaPracticesView.tsx`: style selector in the existing Meditation editor; retains guided mode, guidance, translation editor and upload slots. Blank translated fields are omitted.
- `src/services/sadhanaPracticeValidation.ts`: validates styles and beginning/ending instructions, revalidates category config against the merged record on PATCH, and trims/omits empty translations.
- `tests/sadhanaPractices.test.ts`: create/edit coverage for all styles, media preservation, empty text removal and invalid-style rejection on partial updates.

Existing unrelated admin working-tree changes were retained; the list above identifies only files touched for this task.

### Reuse and storage

Reused `SadhanaPracticesView`, `MeditationView`, `getPracticePresentation`, `getPracticeTarget`, the shared translation editor, `sadhanaPracticeService`, shared server validation, `sadhana-practices`, `sadhanaMediaService` and `sadhana-media`. Kept the existing meditation history/session/reflection/preferences API and persistence RPC. Japa mala/repetition controls, Mantra chanting, Gratitude and Scripture UI were not changed.

Only new JSON key: `category_config.meditation_style`, with `guided`, `silent`, `breathing`, `mantra`, `visualization`, `mindfulness`, `relaxation`. Existing `is_guided` controls audio for styles other than guided/silent. Existing `localized_content.{en,te,hi,kn,ta,ml}.{meaning,instructions}` supplies manually reviewed text; no generated translations were stored.

No migrations, new tables, new API endpoints, data updates, R2 uploads/deletions, permission changes or progress-calculation changes. Existing URLs remain stored as before. Separate legacy meditation content tables are no longer consulted by this customer library; existing content must be authored through Sadhana Practices.

### Verification

- Customer full suite: 130 tests passed, including Japa/Mantra, category definitions, visibility, progress/streak regressions, configuration and library access tests. Subsequently added session-API and mounted UI tests were run separately (see below).
- New mounted Meditation UI test: passed guided/silent rendering, optional looping ambient audio, English/Telugu switching, no completion on opening/audio ending alone, pause/resume and explicit completion. Uses mocked authentication/session services; it does not prove live database writes.
- Session API regression: verifies Sadhana-configured duration and silent mode, rejects other durations, and forwards heartbeat/pause/resume/complete/abandon to the existing RPC using verified ownership and version. Uses a mocked repository, not live PostgreSQL persistence.
- Admin existing full suite: 85 passed. Updated Sadhana suite: 23 passed, including the additional all-style create/edit test (86 distinct admin tests across these runs).
- Admin TypeScript: passed, including after the new test.
- Customer TypeScript: fails on five existing errors in unchanged files: unsupported `focusRingColor` in `ContactView.tsx:167`; missing progress/result fields in `SadhanaProgressEngine.ts:131,226,316,414`. No errors remained in the changed implementation or UI test after fixing its React test-helper import.
- Customer and admin frontend production builds: passed. Existing large-chunk and customer mixed static/dynamic import warnings remain.
- `git diff --check`: passed in the customer repository. Sandbox Node user-info/esbuild access failures required approved test/build runs outside the sandbox.

### Remaining verification limits

The existing `meditation_session_action` RPC is absent from the supplied SQL, and migration 021's session columns differ from those used by the existing runtime. A deployed schema/RPC inspection and authenticated end-to-end session test are still required before claiming live completion, reload persistence or XP/streak updates work. This change deliberately preserves that API instead of inventing replacement progress tables or reward logic. In particular, server-side enforcement of each completion rule cannot be verified without that RPC definition.

No live admin-account, R2 upload or native browser audio playback test was performed. Existing secure upload/authorization tests pass; no credentials or production records were used. The existing session API accepts 1–120 minutes, while admin duration validation permits longer practices; this pre-existing limit is unchanged.

## Customer album-library correction — 2026-12-01

This section supersedes earlier statements above that the customer album library is authored through Sadhana Practices. This correction touches the Customer App only; no Admin files, SQL, schemas, RLS, records, authentication settings, or devotional music implementation were changed.

### Verified navigation and root cause

`HomeView` renders `InnerFlameGateway`. Its `Open Meditation` circle calls `onAction('meditate')`, then `HomeView.handleLotusAction` calls `onTabChange('meditation')`. `App` dispatches that tab to `MeditationView` at `#meditation`. The meditation dashboard's `View All` and `Albums` buttons call `navigate('albums')`, which renders `MeditationAlbumLibrary`. Selecting an album renders its tracks; selecting a track uses the existing inline audio player and its direct audio URL.

The incoming working tree already contained dedicated-table fetching and an album component. The dashboard still offered the old practice catalogue inside the Meditation Library section, making two different catalogues appear to be the same library. That practice entry is now removed from the album-library section. Sadhana categories/practice playback remain separately accessible. The old internal `library` screen is renamed `practices`; restored legacy `library` history entries resolve to `albums`. Browser and Android back now return from a track list to albums before leaving the library. Returning to albums refetches them; opening an album fetches fresh tracks. Forward history restores the selected album when available.

### Data contract and cache isolation

`src/lib/meditationLibrary.ts` lazily imports the initialized `supabase` singleton from `src/lib/supabase.ts`. Exact selections:

- `meditation_albums`: `id,title,slug,description,category,cover_image_url,display_order,is_featured`
- `meditation_tracks`: `id,album_id,title,description,track_type,language,audio_url,thumbnail_url,duration_seconds,display_order`
- `meditation_bell_sounds`: `id,name,description,audio_url,duration_seconds,display_order,is_default`

Every query applies `.eq('status', 'published').order('display_order', { ascending: true })`. Track queries additionally apply `.eq('album_id', albumId)`; the rendered result is defensively filtered to that album ID. Bells load globally in `MeditationView`, not per album. Default selection uses the selected ID, then `is_default`, then the first published bell, then null. The library exposes bell selection/retry and uses the current selection when audio ends.

The album library does not read `albums`, `audio_tracks`, `meditation_practices`, `meditation_audio_assets`, the Sadhana catalogue, local/session storage, public-content cache, or fallback/mock content. No old table query needed removal from the incoming service: the disconnected path was the dashboard's practice-library entry. Music retains its `albums`/`audio_tracks` queries. Sadhana retains its `sadhana_practices`/`meditation_categories` services and existing session/progress behavior. Empty and error results never substitute practice content.

Album category/featured metadata is displayed. Artwork uses track thumbnail then album cover. Language names and ISO codes normalize to the seven supported languages. The existing inline player retains pause/resume, seeking and duration; it ignores obsolete audio events after navigation and plays the selected bell at track end. No new persistence or XP behavior was added to the standalone player.

### Configuration and live read-only verification

Both `supabase.ts` and `customerSupabase.ts` use `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The latter is a separate storage-oriented client that obtains the existing singleton session token; the album library does not use it. Authentication configuration is unchanged.

Local Vite development and production modes both resolve to `yzsfbxvygvxcbyipjzjo.supabase.co`, with a configured key. Read-only REST queries using the configured anonymous client credentials returned HTTP 200 for all three published-table queries: **0 albums, 1 track, 1 bell**. These are anonymous-visible rows, not an assertion about rows hidden by RLS. Thus the live album screen must currently show its genuine empty state. No API keys or tokens were logged.

The Admin repository and hosted deployment settings were not accessed. Their project configuration, authenticated row visibility, and real-device audio playback remain manual checks. Publishing/visibility of the parent album must be checked by an authorized administrator before the live published-track flow can be verified. No database changes were attempted.

For temporary development diagnostics, set `VITE_MEDITATION_DIAGNOSTICS=true` and restart Vite. Diagnostics are gated by `import.meta.env.DEV`: component, singleton client/project hostname, dedicated table, returned count, selected album ID, selected track count and database error code only. They are off by default and excluded from production execution.

### Automated validation

- Baseline `npm test`: **147 passed, 2 failed**. After integration coverage: **148 passed, 2 failed**.
- Focused service, actual Home-circle/rendered navigation, and Sadhana meditation UI tests: **8 passed, 0 failed**. Database responses and audio/animation APIs are controlled fixtures; Home, circle, meditation screen, album component and query service execute their actual code. The production App tab-to-component mapping is additionally asserted from source.
- Coverage includes published-only albums/tracks/bells; album isolation; thumbnail fallback; language filtering; default/first/no bells; selected-bell playback; pause/resume; genuine empty states; errors/retries; browser/Android/UI back; preserved Sadhana guidance/timer behavior.
- Unchanged baseline failure `practiceSessions.test.ts`: importing `lib/auth` eagerly reaches `supabase.ts`, whose Vite-only `import.meta.env` is absent under Node.
- Unchanged baseline failure `sadhanaNavigation.test.tsx`: its Firebase fixture lacks `getAuth` and `GoogleAuthProvider` exports when the auth module is bundled. The separate meditation practice UI regression test passes.
- `npm run lint`: **22 errors**, identical diagnostics to the earlier check; no new errors. Existing errors concern React prop/types, missing `vitest`, and customer XP test types.
- `npm run build`: frontend and server production bundles pass; existing chunk-size/mixed-import warnings remain.

Files changed for this correction: `src/components/MeditationView.tsx`, `src/components/meditation/MeditationAlbumLibrary.tsx`, `src/lib/meditationLibrary.ts`, `src/lib/meditationDiagnostics.ts`, `tests/meditationNavigation.test.tsx`, `tests/meditationView.test.tsx`, `tests/meditationLibrary.test.ts`, `package.json`, and this document. Other pre-existing working-tree edits were preserved.
