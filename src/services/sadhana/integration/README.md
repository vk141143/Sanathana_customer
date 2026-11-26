# Unified Sadhana boundary (preparation only)

Practice screens now send saved-source completion candidates to `client.ts`. Application
startup explicitly supplies a null gateway: confirmation is unavailable, with no new
network endpoint, RPC, database write or XP calculation. Existing session/XP behavior remains.
The provider subscribes to Firebase account changes; current progress screens keep their
legacy views while the gateway is unconfigured. Configured gateways use confirmed snapshots.

- `contracts.ts`: proposed versioned request, discriminated evidence/response, read models and transport ports.
- `validators.ts`: strict runtime validation and detached copies on both transport boundaries.
  Counts/percentages are structural checks, not completion thresholds. Empty reading units,
  zero repetitions and partial duration are allowed as evidence; only a future server may
  determine eligibility. Unknown fields (including tokens and arbitrary XP) are rejected.
- `service.ts`: explicitly instantiated in-memory intent/retry coordinator and progress reader.
  One source per account keeps one immutable request/key. Duplicates coalesce; terminal results
  are reused, never accumulated. Timeout recovery reconciles before resubmission. A null
  reconciliation means the source was not found; a pending result is never resubmitted.
  The caller invokes retries when due. Four attempts by default, exponential delay capped
  at 30 seconds; a server's longer retry-after is respected. Exhaustion needs future explicit
  reconciliation UX. No timers or background submission are activated.
- `mockTransport.ts`: injectable mock only; default pending/no progress, never fake earned XP.
- `client.ts`: source resolution, account-scoped callbacks, snapshot loading, acknowledgement
  queue and stale-account protection. Source resolution is read-only; manual resolution
  retries do not award anything. Submission/reconciliation uses the bounded service below.
- `timezone.ts`: explicit-zone display/calendar arithmetic. No fallback or change to legacy days.
- `adapters.ts`: prospective view models for SadhanaTracker, JourneyView, AchievementsView,
  useSadhanaOverview and SadhanaVisuals. Missing data remains unavailable; level/unlock state
  comes from the snapshot, not XP arithmetic. The old XP-only level card must eventually
  accept the new level model; merely passing legacyOverview into it is insufficient.

`UnifiedProgress.tsx` supplies the configured-gateway views, including a level card that
uses server eligibility, daily/weekly/monthly history and persisted-acknowledgement unlock
presentations. The acknowledgement operation is a contract, not a deployed persistence layer.

Authentication integration must supply a UID and revision that changes on every auth
transition, including sign-out/sign-in with the same UID. The future transport obtains
current credentials at request time, verifies the captured account, and derives server
identity from the verified token. Actor UID in the payload is an account binding, not authority.
Queued requests contain no tokens or journal text. In-memory state is deliberately lost on
reload: durable storage, retention, recovery and privacy policy require a separate approved
adapter. Backend uniqueness on the actual source remains mandatory across reloads/devices.

Before activation: approve endpoint and response contract, source ownership/mappings,
meditation and Chant compatibility, RLS/grants, validation of all five categories, source
and retry-key uniqueness, timezone/late-event rules, authoritative aggregates and permanent
unlocks. No database integration or XP activation is implied by this preparation.
