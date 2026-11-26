# Phase 1 database alignment review — 2026-11-09

Status: architecture proposal and inspection package; migration generation blocked by the identity/security verification gate in section D of the supplied request. This is not a completed migration delivery. No SQL was applied, no customer data was changed, and no application files were changed.

## Evidence and deployment status

Reviewed the supplied schema, Customer source and SQL, the pending Customer session migration, and the sibling `../devotiona_admin-main/devotiona_admin-main` Admin source (migrations 016–021 and `_shared/adminPolicy.ts`). Existing uncommitted work was preserved.

`202611080001_customer_sadhana_practice_sessions.sql` exists. The integration report explicitly calls it proposed/unapplied. That establishes its documented local status, not whether someone subsequently applied it in another environment. No hosted migration history or authenticated database catalog was queried in this review. The schema snapshot omits this table. Neither omission nor presence of a local migration proves deployment state.

The same report records a previous user confirmation that Firebase third-party authentication is enabled. This is relevant evidence, but the configured issuer/project, live grants, policies, and actual accepted token behavior have not been inspected here. Local PGlite tests simulate JWT claims; they do not verify Firebase signatures or hosted Supabase configuration.

## Existing generalized session migration

The exact DDL remains in `supabase/migrations/202611080001_customer_sadhana_practice_sessions.sql`; do not recreate this table in a second migration.

- UUID primary key; `firebase_uid` FK to `public.users(firebase_uid)` with cascade delete; `practice_id` FK to `sadhana_practices(id)` with restrict delete.
- Categories currently exclude meditation: Japa, mantra, gratitude, scripture reading. Status is `in_progress`, `completed`, or `abandoned`.
- Stores retry UUID, start/completion times, elapsed seconds, repetitions, malas, submitted entry count, reflection text array, audio position/completion, manual completion, scripture reference and reading position, and created/updated times.
- Unique `(firebase_uid, client_session_key)`; partial unique `(firebase_uid, practice_id)` for open sessions; history index `(firebase_uid, practice_id, started_at desc)`.
- Nonnegative counters; at most 100 reflection entries; completion timestamp iff completed; scripture JSON restricted to scripture category; entry count/text restricted to gratitude.
- RLS enabled. Anonymous/public grants revoked. Authenticated SELECT/INSERT/UPDATE require JWT `sub = firebase_uid`; no customer DELETE grant.
- Guard trigger prevents changes to owner, practice, category, retry key and start time; prevents updates to closed sessions; verifies active/unarchived practice and matching category on insert; limits individual reflection text to 2,000 characters.
- No callable session RPC and no XP award function. The trigger is not proof of completed practice: customers can submit completion flags and counters. Never award XP simply on an existing row becoming `completed`.
- `practiceSessions.ts` and `SadhanaPracticesView.tsx` already depend on this table, including history, restoration and repeat sessions.

## Identity and authorization findings

Recommended canonical customer principal: verified Firebase project/issuer plus UID. Retain `public.users` as the existing customer profile, with its independently generated UUID; do not create another customer identity table. Use the existing UID FK only after profile identity fields are secured.

The checked-in `supabase_users.sql` permits anonymous/authenticated reads, inserts and updates with unrestricted predicates. If deployed, an attacker can tamper with profile bindings. An FK to that table alone is not secure ownership. Registration currently depends on the legacy profile path, so changing its grants without aligning registration would break an existing feature.

There is no verified mapping from Firebase UID to `auth.users.id`. Do not cast UID to UUID or join identities by email. Existing Sadhana `user_id` fields reference `auth.users`, whereas meditation uses Firebase UID and Chant uses `chant_identities.id`. Preserve those legacy IDs and rows; do not backfill an invented mapping. Chant source ownership is resolved through its existing protected identity table and verified Firebase UID. It is not a new canonical customer table.

Customer meditation and Chant APIs verify Firebase ID tokens server-side and derive UID from the verified token. A service-only award RPC may accept that trusted UID; browser execution must be revoked, and HTTP handlers must never forward a body-supplied UID. Every source lookup must verify owner in the same transaction.

The actual sibling Admin application signs in with Supabase Auth. Its Edge Function helper calls `auth.getUser()`, then resolves an active `admin_users` profile using the verified user's email. Writes require `editor` or `super_admin`; `viewer` is read-only. Existing Sadhana catalogue DDL grants writes only to `service_role`, with administration through those verified functions. Preserve this architecture for configuration writes. The Customer repository's Firebase `chant_admin_bindings` mechanism is separate and must not be assumed to authorize this Admin application.

New private tables should have RLS, no anonymous access, no direct customer XP/configuration/achievement mutations, and no broad authenticated write grants. Until the Firebase provider contract is verified, use the established verified backend for private reads and writes rather than guessing JWT issuer predicates. Service-role access bypasses RLS: it requires explicit owner and Admin checks in the trusted backend/function path. A false policy does not override another permissive policy; inspect all live policies and grants.

## Meditation alignment proposal

Keep `user_meditation_sessions.practice_id -> meditation_practices.id`. The specialized catalogue contains stages, phases, translations and audio assets and must remain intact. `sadhana_practices.meditation_category_id` is a category reference, not a mapping to a specific meditation practice.

Propose a nullable, explicit `sadhana_practices.meditation_practice_id -> meditation_practices.id`, populated only through reviewed Admin configuration, plus a nullable `user_meditation_sessions.sadhana_practice_id` to snapshot the generalized practice selected at session start. Do not infer mappings from title, slug, category or coincidentally equal UUIDs. Block new linked sessions when no mapping is configured. Existing specialized sessions remain valid and unmodified.

Extend the existing generalized sessions to support meditation only after its category constraint and trigger are inspected. Add a nullable unique `meditation_session_id` FK. A trusted finalization path inserts the generalized completion once, with owner verified against the source. Customers cannot attach or mutate source references, validation evidence or reward fields. Use a source uniqueness constraint in the ledger as well as the bridge: a fresh retry key must never re-award the same real session.

The Customer runtime also expects `session_type`, `active_duration_seconds`, and an `in_progress` status, while the supplied schema has `elapsed_duration_seconds` and `active`. Preferences differ too (`preferred_session_type`/`ambient_enabled` versus `preferred_meditation_type`/`enable_ambient_audio`). This requires a backend response/input adapter or a reviewed compatibility contract, not only a foreign-key change.

`meditation_session_action` is called by Customer but its definition is absent from both inspected repositories. Its existing XP effects, locks, triggers and grants are unknown. Do not install a competing award trigger before this function is inspected: it could double-award an existing completion.

## Reflection compatibility

Keep `session_id`, `mood_before`, `mood_after`, `gratitude_text` and `reflection_text`. Proposed backend adapter: request/response `meditation_session_id` maps to `session_id`; current post-session `mood` maps to `mood_after`. Add nullable `intention_text` if required: intention is not gratitude and must not overwrite it. Do not duplicate session foreign keys merely to preserve an API field name. No historical values are rewritten. Ownership must match the completed meditation session and authenticated customer. Adapter implementation is a later code change, not included here.

## Shared model proposal (not applied DDL)

| Object | Reuse or proposed extension |
|---|---|
| `public.users` | Preserve profile and UUID; secure identity mutation first; add validated IANA timezone preference with documented UTC fallback. |
| `sadhana_practices` | Preserve five categories; explicit nullable specialized meditation mapping; version completion rules used by new sessions. |
| `customer_sadhana_practice_sessions` | Reuse; add meditation support, unique source links, trusted validation timestamp/rule version, completion percent, listening ratio, timezone/local date snapshot. Existing client-authored fields are evidence, not authority. |
| `user_meditation_sessions` | Preserve specialized FK and functionality; optional generalized practice reference; existing source remains authoritative after RPC inspection. |
| `chant_sessions` | Preserve identity, optimistic versioning and locked action RPC. An explicit practice mapping is required for linking legacy chants; never substitute `chants.id` for a Sadhana ID. |
| `sadhana_progress` | Retain legacy data; eventually expose a server-maintained projection. Audit duplicate Firebase owners and legacy auth-only rows before adding owner uniqueness or reconciling totals. |
| `sadhana_practice_log` | Retain legacy history; do not treat client-written `xp_awarded` as an immutable ledger or assume all entries are validated. |
| `sadhana_milestones` | Preserve historical streak awards; new permanent achievement records have richer evidence and separate stable codes. |
| Proposed `sadhana_xp_events` | Append-only ledger, owner, source type/ID, generalized session FK, awarded amount, rule version, immutable completion timezone/date, creation timestamp. Unique real source; unique customer/local date for visit events. No client-supplied amount. No cascading ledger deletion with a profile/session. |
| Proposed configuration | Versioned practice XP rules, level requirements and achievement definitions; published read contract shared by Customer and Admin. Activation audited; no retroactive recalculation of earned XP. |
| Proposed daily projection | One customer/local-date row with four weighted categories, independent scripture activity, daily XP, minutes, counts, perfect-day status. Rebuildable from validated history. |
| Proposed streak projection | One customer/streak-kind row: Sadhana, each of five categories, visit; current/longest/last eligible date. Visit never contributes to practice consistency. |
| Proposed permanent unlocks | Unique customer/achievement code, definition version, timestamp, XP/consistency/average at unlock, artwork reference and presentation acknowledgement. Never removed by missed days. |
| Proposed reading completion records | Unique customer/content identity and unit (verse/chapter), tied to validated session; reopening or a new session key cannot re-award previously completed content. Position alone is not completion. |

Daily visit is a ledger event, not a fake practice/session. The event references its own server-generated identity and trusted date. Per-event timezone/date is frozen at acceptance; timezone changes affect future activity only, under a reviewed anti-abuse rule. Do not trust device timestamps for unlimited backdated completion. Offline evidence validation and allowed lateness must be specified before activation.

## Proposed awarding API contract

These are specifications, not executable function definitions. Exact definitions depend on the missing identity/session contracts.

- `finalize_sadhana_source(verified_uid, source_kind, source_id)`: service-only. Lock source and customer projection in a consistent order; resolve and validate ownership, practice mapping, status, duration/repetitions/listening/entries/reading evidence; reject fabricated or unsupported sources. Freeze rule/timezone snapshot. Insert one validated generalized completion and one ledger event, update daily/streak/level/unlock projections atomically. Return the original result on retry; reject conflicting reuse. Do not accept XP, owner date, category or completion percentage as authority from the browser.
- `record_sadhana_visit(verified_uid)`: service-only, derives current date from saved timezone and server time, awards exactly 2 once per local date, updates visit streak only. Concurrent retries converge on the same event.
- `read_sadhana_progress(verified_uid, period)`: authorized backend read of shared projections/history, including daily/lifetime XP separately and category/reading/visit streaks.
- Admin rule activation: existing verified Admin Edge Function must enforce active editor/super-admin and validate configuration as a whole. DB operations must reject invalid weights, thresholds, amounts and unsupported rule versions; retain audit actor and previous version. No browser direct UPDATE grants.

The ledger must reject UPDATE/DELETE through application roles and triggers, including accidental privileged application writes. Database owners can still administer a database; “immutable” describes the application contract, not protection against its DBA. Historical XP reconciliation must be reviewed separately; do not silently set lifetime XP to a new empty ledger sum.

## Rules preserved and decisions still pending

Preserve base XP 10 meditation, 10 Japa, 6 mantra, 3 gratitude; existing level multipliers 1.0 down to 0.1, rounding and minimum 1. These are existing code values, not proof of deployed awarding. Scripture XP is unspecified: do not activate a fabricated amount. Visit XP is explicitly 2.

Preserve weights 35/35/20/10, Sadhana threshold 60%, mantra listen ratio 0.80. Scripture is separate. Preserve level thresholds 0, 100, 300, 700, 1500, 3000, 6000, 12000, 25000, 100000 and their existing names. No level 11.

The supplied consistency-day and average thresholds, and Eternal Journey days 210/270/365/500/730/1000, are proposals. Keep inactive until approved. Eternal Journey average requirements are not supplied. Resolve how default level 1 at 0 XP relates to its proposed one-day/30% eligibility. Define rolling window length, partial-session aggregation and repeat-session reward limits. Exclude future days, include elapsed missed days as zero, and exclude an unfinished current day from missed-day averages. Preserve previously earned levels and XP through streak resets.

## Required inspection before migration generation

1. Run the adjacent read-only inspection SQL through an authorized database operator and supply schema metadata, not credentials or customer rows. It lists actual columns, constraints, policies, grants, triggers and relevant routine definitions. Migration history is a separate optional query.
2. Supply non-secret Firebase provider settings: configured project/issuer, expected audience/role and whether Supabase Auth customer accounts also exist. Demonstrate an authenticated customer can read only their own generalized sessions. An SQL-editor owner query does not test customer RLS.
3. Supply `meditation_session_action` and all its dependencies, triggers and EXECUTE grants. Establish whether/how it already awards XP. Supply evidence for any actual legacy Firebase-to-auth UUID mapping, or explicitly confirm none exists.
4. Confirm live `public.users` grants/ownership protection and the registration path that can safely coexist with identity immutability. If permissive legacy policies remain, profile identity hardening is a prerequisite.
5. Establish approved catalogue mappings; never auto-assign existing history. Inspect live Admin role security and rule-edit authorization.

Section D explicitly says to stop if a secure mapping cannot be established. Therefore `supabase/migrations/202611090001_sadhana_xp_progress_system.sql` has deliberately NOT been created as a placeholder or as falsely complete deployment SQL. Items 4 and 7 of the requested deliverables (complete migration and executable awarding functions) remain blocked. The schema snapshot alone cannot settle these checks.

## Verification and rollback plan

The read-only inspection file is a preflight artifact; it has not been run against any database. No new runtime code or migration exists to build/test in this phase. Existing tests were inspected, not rerun. No production behavior was verified.

After an actual migration is generated, rerun catalog inspection and test with two Firebase customers, anonymous access, a Supabase Admin viewer/editor/inactive account, and service-only callers. Test cross-owner source rejection, direct XP/config/unlock mutation rejection, duplicate and concurrent completion, visit replay, midnight/timezone transitions, missed days, preserved XP/unlocks, reading deduplication, atomic failure/retry and legacy session compatibility. Verify source/ledger counts and daily-to-lifetime reconciliation without changing existing balances. Concrete post-migration data queries depend on the finalized column contract and are not claimed delivered yet.

Use transactional additive DDL with schema preconditions that fail rather than silently accepting incompatible objects. Never apply the earlier create-table migration blindly if the table already exists. On rollback, disable new awarding/config activation at the trusted API boundary, restore the previous compatible application version, retain all new sessions, ledger rows and unlocks, and use a reviewed forward repair. Do not drop populated tables or delete events to roll back. There is no database rollback action for this review because nothing was applied.
