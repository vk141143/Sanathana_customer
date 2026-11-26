# Customer Sadhana implementation status — 2026-11-09

## Status and scope

Implementation preparation is tested locally. The production end-to-end XP flow is **not complete or activated**.
The existing dirty working tree was inspected and extended; prior catalogue, Meditation,
practice persistence and Netlify work was preserved. No database calls, SQL execution,
migration application, deployment, data reset or credential changes were performed.
No SQL file was created in this continuation. The already-present generalized-session
migration and Phase 1 inspection SQL remain unapplied by this work.

`src/main.tsx` deliberately constructs `createSadhanaClient(null)`. Saved activities show
confirmation unavailable; existing progress screens remain the fallback. No success is
fabricated. The server processor is not mounted in Express or Netlify and has no database
adapter. Neither importing it nor importing the proposed configuration activates rewards.

## Implemented

| Category | Completion candidate | Limitation |
| --- | --- | --- |
| Meditation | Successful saved completion supplies the meditation session ID and captured Firebase owner | Existing RPC and FK mapping require live verification; legacy XP side effects must be reconciled |
| Japa | Saved Chant completion, plus configured generalized practice completion | A positive count or browser target is not trusted evidence; local-only counters have no durable source |
| Mantra | Successful configured practice save supplies the generalized session ID | Playback position/audio-ended is only a claim; server-measured listening evidence is not available |
| Gratitude | Successful configured practice save supplies its session ID | Server must validate owned entries; standalone local journal remains local and explicitly labelled |
| Scripture Reading | Explicit verse/chapter selections accompany successful configured practice completion | Selections are in-memory claims; restoring reading position does not emit them; standalone reader has no account-backed completion |

Existing completion rules and persistence contracts are unchanged. A legacy session can
still be saved complete without qualifying for new XP. The new service does not turn that
status into reward evidence. Scripture selections do not persist through reload yet.

The integration layer provides strict runtime contracts, account transition revisions,
one request key per in-memory source intent, concurrent callback coalescing, bounded
submission/reconciliation retries, ambiguous-response handling and stale response rejection.
No token or journal text is stored in retry state. Reload recovery requires backend source
uniqueness and an approved durable recovery design; memory alone is not cross-device protection.

Configured-gateway UI supports confirmed overview, six practice/overall streaks, daily/
weekly/monthly history, server-provided level eligibility, permanent achievement history,
and acknowledgement-controlled unlock presentations with focus handling/reduced motion.
Saving, pending, confirmed completion, confirmed XP, rejection and unavailable states are
distinct. Missing data does not become zero earned XP. Achievement acknowledgement persistence
is a gateway requirement, not an implemented database feature. The legacy useSadhanaOverview
and SadhanaVisuals remain intact; configured views use a separate server-confirmed level card.

## Server contract and persistence design

`server/sadhana/processor.ts` verifies a Firebase ID token with Firebase Admin, revocation
checking, expected project audience and issuer. It compares the request's actor binding to
the verified UID. Tests inject a verifier; they do not prove deployed Firebase configuration.
Use `(Firebase project ID, Firebase UID)` as the canonical customer principal. Do not cast
that UID to `auth.users.id`. Preserve `chant_identities.id`, existing session FKs and historical
rows. A trusted adapter must resolve the existing identity mapping explicitly.

The processor consumes a trusted `ValidatedSource` from a repository, never from the browser.
Client-report provenance, unreconciled legacy rewards, invalid ownership, unapproved rules
and incomplete historical reconciliation fail closed. Server timestamps and a persisted
timezone determine the proposed acceptance date. The client timestamp and playback/counter
claims cannot override the trusted source. Accept-on-processing-date is a proposal: offline,
late-event and timezone-change policies still need approval.

The persistence contract requires one serialized transaction per customer containing:

1. Request-key lookup and binding; uniqueness on principal + idempotency key.
2. Owned source resolution; uniqueness on principal + source kind + source ID.
3. Server evidence validation and legacy-reward reconciliation.
4. Append-only XP event, accepted activity, progress projection and request result.
5. Unique permanent achievement records by principal + achievement code.
6. Reading content-unit uniqueness, scoped to canonical catalogue identity.

An immutable ledger event records principal, source reference, practice, category, key, XP,
rule version, server acceptance time, timezone and fixed local date. Do not overwrite events
or cascade-delete them when catalogue/user records change. Future corrections should be
audited compensating events under a separately approved contract; no correction API exists now.
Permanent unlocks store timestamp, XP, consistency and average at unlock. Presentation
acknowledgements must be separate, durable, owned records, idempotently acknowledged.

The repository interface requires rollback of the entire operation and database uniqueness,
not a series of REST upserts. The test fake serializes and clones transactions; real PostgreSQL
atomicity, grants, triggers and RLS remain unverified and unimplemented.

The projection preserves an explicitly reconciled opening XP balance, highest unlocked level,
longest streaks and achievement history. It computes category streaks and the overall streak
from accepted local dates. Overall daily completion keeps the four weights 35/35/20/10 and
60% threshold. Scripture has its own streak and ledger category, with zero contribution to
those weights. Missed days reset current streaks without reducing XP or permanent unlocks.
The current incomplete day has yesterday grace; elapsed missed days contribute zero to
the proposed rolling average. Historical local dates are retained when timezone changes.

The configuration is explicitly `approved: false`. Existing XP bases/multipliers and ten
level names/XP thresholds are referenced, not activated. Proposed consistency thresholds,
30-day average window and one daily category reward require approval. Meditation eligibility,
Scripture reward unit/base XP, and Eternal Journey average thresholds remain unset. There
is no Level 11. Eternal unlock rules remain inactive until approved. Reading dedup currently
rejects a whole candidate containing any previously credited unit; partial credit semantics
must be approved. Historical import must not accidentally earn a second reward or new popup.

## Production blockers and prerequisites

- Supply the actual live metadata audit: table columns/constraints/indexes, function bodies,
  triggers, grants, RLS policies and migration history. A local migration is not deployment proof.
- Verify `customer_sadhana_practice_sessions` deployment and actual authenticated requests.
  Its client-writable completion fields cannot be used as trusted reward proof.
- Resolve Meditation's `sadhana_practices` versus `meditation_practices` identity mapping,
  session column/status differences and reflection column differences. Inspect the actual
  `meditation_session_action` definition and existing XP effects before connecting candidates.
- Verify Firebase third-party auth on the intended Supabase project and actual token-bearing
  requests. The plain anon profile client is not proof of Firebase-authenticated Supabase access.
- Review broad `public.users` access and every affected policy/grant. Customers may read only
  their own progress/unlocks; ledger/projection/unlock writes must be server-only. Admin reads
  and mutations must follow verified existing `admin_users` active roles, never a browser flag.
- Establish trustworthy evidence for all five categories. Existing server storage of browser
  counters or playback position alone does not establish verified repetitions/listening.
- Reconcile historical XP, dates, identity ownership, highest levels and achievements using a
  reviewed non-destructive import plan. No empty-history assumption or automatic backfill exists.
- Approve rule version, meditation ratio, Scripture reward model, consistency averaging,
  timezone edits/late arrivals, historical presentation state and daily cap semantics.
- Implement the transactional repository and server gateway endpoints, owner-scoped reads,
  reconciliation lookup, progress ranges and persistent acknowledgement queue. Verify real
  credentials/rate limits/log redaction/server secret storage before mounting routes.
- Test migrations and RLS in an isolated environment with concurrent requests, rollback faults,
  Firebase identities, legacy snapshots and restart recovery; review SQL before any deployment.

Recommended sequence: verify live audit → approve mappings/evidence/rules and historical
reconciliation → design reviewed additive SQL → implement repository/gateway → run isolated
transaction/security/migration tests → connect customer gateway → verify all five full journeys
and cross-device recovery → obtain separate production migration/deployment authorization.

## File inventory for this continuation

Created:

- `server/sadhana/contract.ts`, `processor.ts`, `projection.ts`, `proposedConfiguration.ts`
- `src/services/sadhana/integration/client.ts`
- `src/components/sadhana/UnifiedSadhanaContext.tsx`, `UnifiedProgress.tsx`, `unified-progress.css`
- `tests/sadhanaClient.test.tsx`, `tests/sadhanaProcessor.test.ts`
- `SADHANA_IMPLEMENTATION_STATUS.md`

Extended:

- `src/services/sadhana/integration/contracts.ts`, `validators.ts`, `README.md`
- `src/main.tsx`, `package.json` (integration test command only)
- `src/components/MeditationView.tsx`, `SadhanaPracticesView.tsx`, `ScriptureReader.tsx`
- `src/components/chant/ChantExperienceContent.tsx`, `GratitudeModal.tsx`
- `src/components/SadhanaTracker.tsx`, `JourneyView.tsx`, `AchievementsView.tsx`

Other dirty files shown by git predate this continuation. In particular the existing migration,
Netlify function/configuration, package lock and catalogue/session persistence changes were
not recreated or replaced. The earlier contract preparation files remain part of this tree.

## Validation

- `npm run test:sadhana-integration`: **32 passed**, zero failed. Mocked client, server verifier
  and transactional repository; no SQL. Covers duplicate/alias requests, timeout reconciliation,
  bounded retries, account switching, invalid evidence/category/timezone, trusted thresholds,
  DST/date boundaries, rollback, history preservation, reading dedup and unavailable UI.
- Selected existing screen/session tests plus the six new client tests: **51 passed**, zero
  failed. Files: chantReact, healingReader, meditationApi, meditationFunction, meditationRouter,
  meditationView, practiceSessions, sadhanaClient, sadhanaNavigation, sadhanaPractices,
  sadhanaRedesign. This includes mounted existing flows and static new-view rendering, not
  a live browser/database end-to-end test.
- Strict targeted TypeScript check of new server modules, client coordinator and processor
  tests: **passed**.
- `npm run lint` is the project's `tsc --noEmit`: **fails with 20 pre-existing errors** in
  ChantExperienceContent, FestivalDetailView, GratitudeModal, SacredScroll, SadhanaPracticesView,
  ScriptureReader, legacy SadhanaProgressEngine and sacredScroll tests. No new integration/server
  module errors. No separate ESLint script is configured.
- `npm run build`: **passed** frontend and server build. Existing warnings: mixed static/dynamic
  imports, large frontend chunk, and browser `import.meta` inside the existing CJS server bundle.
- Full `npm test` was not run because it includes SQL-executing tests (chant, chantFlow,
  practiceSessionsRls). No claim is made that live RLS or migrations have been verified.
- No live end-to-end XP, persistent acknowledgement, database rollback/concurrency, migration
  preservation or production authentication test was performed. Those are activation blockers.
