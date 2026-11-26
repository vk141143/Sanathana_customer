/** Proposed customer boundary only. No table names, endpoints or award rules. */
export const categories = ['meditation', 'japa', 'mantra', 'gratitude', 'scripture_reading'] as const;
export type Category = typeof categories[number];
export interface ActivityEnvelope {
  version: 1;
  idempotencyKey: string;
  actor: { provider: 'firebase'; uid: string };
  practiceId: string;
  sourceSessionId: string;
  clientCompletedAt: string;
  userTimezone: string;
}
/** All evidence is client-observed, NOT proof of eligibility. */
export type ActivityEvidence =
  | { category: 'meditation'; sourceKind: 'meditation_session'; evidence: { sourceVersion: number; plannedSeconds: number; observedActiveSeconds: number; method: 'timer' | 'manual' | 'audio' } }
  | { category: 'japa'; sourceKind: 'chant_session' | 'sadhana_session'; evidence: { repetitions: number; targetRepetitions: number; observedActiveSeconds: number } }
  | { category: 'mantra'; sourceKind: 'sadhana_session'; evidence:
      | { method: 'audio'; mediaId: string; observedListenedSeconds: number; durationSeconds: number }
      | { method: 'repetitions'; repetitions: number; targetRepetitions: number }
      | { method: 'timer'; observedActiveSeconds: number }
      | { method: 'manual' } }
  | { category: 'gratitude'; sourceKind: 'sadhana_session'; evidence: { method: 'entries' | 'manual'; submittedEntryCount: number } }
  | { category: 'scripture_reading'; sourceKind: 'sadhana_session'; evidence: { method: 'explicit_completion'; scriptureId: string; completedUnits: ReadingUnit[] } };
export type ReadingUnit = { kind: 'verse'; chapterId: string; verseId: string } | { kind: 'chapter'; chapterId: string };
export type ActivitySubmissionRequest = ActivityEnvelope & ActivityEvidence;
export type ActivityIntent = Omit<ActivityEnvelope, 'idempotencyKey'> & ActivityEvidence;
export interface ConfirmedCompletion {
  status: 'confirmed'; submissionId: string; replayed: boolean;
  award: { xpEventId: string; xpAwarded: number; lifetimeXp: number; dailyXp: number } | null;
  localPracticeDate: string; timezone: string; progressRevision: string;
  newlyUnlockedAchievementIds: string[];
}
export interface PendingCompletion { status: 'pending'; submissionId: string; retryAfterMs: number }
export interface RejectedCompletion { status: 'rejected'; code: string; message: string; retryable: false }
export type CompletionResponse = ConfirmedCompletion | PendingCompletion | RejectedCompletion;
export interface CategoryStreak {
  kind: Category | 'sadhana' | 'visit'; current: number; longest: number; lastCompletedDate: string | null;
}
export interface DailyProgress {
  date: string; timezone: string; xp: number; completionPercent: number;
  complete: boolean; perfect: boolean; practiceCount: number; practiceMinutes: number;
  categories: Record<Category, { complete: boolean; completionPercent: number }>;
}
export interface LevelEligibility {
  level: number; name: string; unlocked: boolean; eligible: boolean;
  requiredXp: number; requiredConsistencyDays: number; requiredAveragePercent: number;
}
export interface AchievementUnlock {
  id: string; code: string; name: string; description: string; artworkReference: string | null;
  unlockedAt: string; xpAtUnlock: number; consistencyDaysAtUnlock: number; averagePercentAtUnlock: number;
}
export interface ProgressSnapshot {
  firebaseUid: string; revision: string; asOf: string; timezone: string;
  lifetimeXp: number; consistencyDays: number; averageCompletionPercent: number;
  currentLevel: number; levels: LevelEligibility[]; streaks: CategoryStreak[];
  achievements: AchievementUnlock[]; daily: DailyProgress[];
}
export interface ProgressQuery { from: string; through: string }
/** Capture an auth revision that changes on EVERY sign-in/sign-out, even A -> B -> A. */
export interface AccountContext { uid: string; revision: string }
export interface ActivityTransport {
  submit(request: ActivitySubmissionRequest, account: AccountContext): Promise<unknown>;
  reconcile(key: string, account: AccountContext): Promise<unknown | null>;
}
export interface ProgressTransport { read(query: ProgressQuery, account: AccountContext): Promise<unknown | null> }
export type SubmissionState =
  | { status: 'saving' }
  | { status: 'waiting'; retryAt: number; attempts: number; exhausted: boolean }
  | { status: 'account_changed' }
  | { status: 'unavailable'; message: string }
  | { status: 'result'; response: CompletionResponse };

/** A saved source is only a candidate for validation, never proof of completion. */
export interface CompletionSource {
  kind: 'meditation_session' | 'chant_session' | 'sadhana_session';
  id: string;
  category: Category;
  readingUnits: ReadingUnit[];
}
/** Implement only after the shared server contract and existing reward side effects are verified. */
export interface SadhanaGateway extends ActivityTransport, ProgressTransport {
  overview(account: AccountContext): Promise<unknown | null>;
  // Resolves catalogue mapping, timezone and source metadata. Not an award operation.
  prepareSource(source: CompletionSource, account: AccountContext): Promise<unknown>;
  pendingPresentations(account: AccountContext): Promise<unknown>;
  acknowledgePresentation(id: string, account: AccountContext): Promise<unknown>;
}
