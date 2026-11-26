import type { AchievementUnlock, ActivitySubmissionRequest, Category, ConfirmedCompletion, ProgressSnapshot, ReadingUnit } from '../../src/services/sadhana/integration/contracts';

export interface VerifiedCustomer { uid: string; firebaseProjectId: string }
export interface RewardConfiguration {
  version: string;
  approved: boolean;
  baseXp: Record<Category, number | null>;
  multipliers: Record<number, number>;
  minimumXp: number;
  dailyAwardLimit: number;
  meditationMinimumRatio: number | null;
  mantraMinimumRatio: number;
  readingRewardUnit: 'verse' | 'chapter' | null;
  averageWindowDays: number;
  levels: Array<{ level: number; name: string; requiredXp: number; consistencyDays: number; averagePercent: number }>;
  eternal: Array<{ code: string; name: string; days: number; averagePercent: number | null }>;
}
/** Only a trusted repository adapter may construct this after verifying persisted evidence.
 * Do NOT copy these fields from browser payloads or the client-writable generalized table.
 */
export interface ValidatedSource {
  kind: ActivitySubmissionRequest['sourceKind']; id: string; firebaseUid: string;
  practiceId: string; category: Category; closed: boolean;
  provenance: 'trusted_session' | 'client_report'; legacyRewardsReconciled: boolean;
  method: 'duration' | 'repetitions' | 'listening' | 'entries' | 'reading';
  plannedSeconds: number; verifiedActiveSeconds: number;
  targetRepetitions: number; verifiedRepetitions: number;
  mediaDurationSeconds: number; verifiedListenedSeconds: number;
  requiredEntries: number; validatedEntries: number;
  verifiedReadingUnits: ReadingUnit[];
}
export interface AcceptedActivity {
  id: string; firebaseUid: string; sourceKind: ValidatedSource['kind']; sourceId: string;
  practiceId: string; category: Category; acceptedAt: string; timezone: string; localDate: string;
  minutes: number; readingUnits: ReadingUnit[]; xp: number; configurationVersion: string;
}
export interface XpLedgerEvent {
  id: string; customer: VerifiedCustomer; sourceKind: ValidatedSource['kind']; sourceId: string;
  practiceId: string; category: Category; idempotencyKey: string; xp: number;
  configurationVersion: string; acceptedAt: string; timezone: string; localDate: string;
}
export interface HistoricalState {
  /** Explicitly reconciled opening balance; never inferred from an empty ledger. */
  openingXp: number; highestUnlockedLevel: number; historyStartDate: string;
  historyComplete: boolean;
  activities: AcceptedActivity[];
  achievements: AchievementUnlock[];
  longestStreaks: Partial<Record<Category | 'sadhana', number>>;
}
export interface CompletionCommit {
  request: ActivitySubmissionRequest;
  event: XpLedgerEvent;
  activity: AcceptedActivity;
  snapshot: ProgressSnapshot;
  newAchievements: AchievementUnlock[];
  response: ConfirmedCompletion;
}
export interface CustomerTransaction {
  /** Database/server time and persisted timezone, never client supplied. */
  now: string;
  timezone: string;
  configuration: RewardConfiguration;
  findRequest(key: string): Promise<{ sourceKind: string; sourceId: string; practiceId: string; category: Category; response: ConfirmedCompletion } | null>;
  findSourceResult(kind: string, id: string): Promise<ConfirmedCompletion | null>;
  /** Must atomically bind retry aliases without changing the recorded award. */
  bindRequest(request: ActivitySubmissionRequest, response: ConfirmedCompletion): Promise<void>;
  loadSource(kind: string, id: string): Promise<ValidatedSource | null>;
  loadHistory(): Promise<HistoricalState>;
  /** Atomic insert ledger + accepted activity + request + projection + unique unlocks.
   * Database UNIQUE(customer, request_key), UNIQUE(customer, source_kind, source_id),
   * UNIQUE(customer, achievement_code), and content-unit uniqueness are required.
   * Append-only ledger grants/triggers are required. No overwrite/upsert of events.
   */
  commit(value: CompletionCommit): Promise<void>;
}
export interface SadhanaRepository {
  /** Serialize per customer (including request/source lookup) and rollback all writes on error.
   * A production implementation MUST use one PostgreSQL transaction/secure RPC, not
   * a sequence of REST inserts. Preserve existing FKs and do not infer identity mappings.
   */
  transaction<T>(customer: VerifiedCustomer, work: (tx: CustomerTransaction) => Promise<T>): Promise<T>;
}
export class SadhanaError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 422) { super(message); }
}
