import type { ActivitySubmissionRequest, CompletionResponse, ProgressSnapshot, ProgressQuery, CompletionSource, ActivityIntent } from './contracts';
import { categories } from './contracts';
import { isCalendarDate, isTimezone } from './timezone';

export class ContractError extends Error {}
type Check = (value: unknown) => boolean;
const text: Check = v => typeof v === 'string' && v.trim().length > 0 && v.length <= 2048;
const description: Check = v => typeof v === 'string' && v.length <= 10000;
const count: Check = v => Number.isSafeInteger(v) && Number(v) >= 0;
const number: Check = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const percent: Check = v => number(v) && Number(v) <= 100;
const bool: Check = v => typeof v === 'boolean';
const uuid: Check = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const instant: Check = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(v) && isCalendarDate(v.slice(0, 10)) && Number.isFinite(Date.parse(v));
const one = (...values: unknown[]): Check => v => values.includes(v);
const nullable = (check: Check): Check => v => v === null || check(v);
const array = (check: Check): Check => v => Array.isArray(v) && v.length <= 10000 && v.every(check);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Exact keys prevent silently forwarding tokens, arbitrary XP or unknown fields. */
const object = (fields: Record<string, Check>): Check => v => record(v) &&
  Object.keys(v).length === Object.keys(fields).length && Object.entries(fields).every(([k, check]) => Object.hasOwn(v, k) && check(v[k]));
const branch = (key: string, choices: Record<string, Check>): Check => v => record(v) && typeof v[key] === 'string' && Object.hasOwn(choices, v[key]) && choices[v[key] as string](v);
const parse = <T>(value: unknown, check: Check, name: string): T => {
  if (!check(value)) throw new ContractError(`Invalid ${name}.`);
  return structuredClone(value) as T;
};
const readingUnit = branch('kind', {
  verse: object({ kind: one('verse'), chapterId: text, verseId: text }),
  chapter: object({ kind: one('chapter'), chapterId: text }),
});
const envelope = {
  version: one(1), idempotencyKey: uuid,
  actor: object({ provider: one('firebase'), uid: text }),
  practiceId: text, sourceSessionId: text, clientCompletedAt: instant, userTimezone: isTimezone,
};
const activity = branch('category', {
  meditation: object({ ...envelope, category: one('meditation'), sourceKind: one('meditation_session'), evidence: object({ sourceVersion: count, plannedSeconds: number, observedActiveSeconds: number, method: one('timer', 'manual', 'audio') }) }),
  japa: object({ ...envelope, category: one('japa'), sourceKind: one('chant_session', 'sadhana_session'), evidence: object({ repetitions: count, targetRepetitions: count, observedActiveSeconds: number }) }),
  mantra: object({ ...envelope, category: one('mantra'), sourceKind: one('sadhana_session'), evidence: branch('method', {
    audio: object({ method: one('audio'), mediaId: text, observedListenedSeconds: number, durationSeconds: number }),
    repetitions: object({ method: one('repetitions'), repetitions: count, targetRepetitions: count }),
    timer: object({ method: one('timer'), observedActiveSeconds: number }), manual: object({ method: one('manual') }),
  }) }),
  gratitude: object({ ...envelope, category: one('gratitude'), sourceKind: one('sadhana_session'), evidence: object({ method: one('entries', 'manual'), submittedEntryCount: count }) }),
  scripture_reading: object({ ...envelope, category: one('scripture_reading'), sourceKind: one('sadhana_session'), evidence: object({ method: one('explicit_completion'), scriptureId: text, completedUnits: array(readingUnit) }) }),
});
const completion = branch('status', {
  confirmed: object({ status: one('confirmed'), submissionId: text, replayed: bool,
    award: nullable(object({ xpEventId: text, xpAwarded: count, lifetimeXp: count, dailyXp: count })),
    localPracticeDate: isCalendarDate, timezone: isTimezone, progressRevision: text, newlyUnlockedAchievementIds: array(text) }),
  pending: object({ status: one('pending'), submissionId: text, retryAfterMs: count }),
  rejected: object({ status: one('rejected'), code: text, message: text, retryable: one(false) }),
});
const level = object({ level: v => count(v) && Number(v) >= 1 && Number(v) <= 10, name: text, unlocked: bool, eligible: bool, requiredXp: count, requiredConsistencyDays: count, requiredAveragePercent: percent });
const streak = object({ kind: one(...categories, 'sadhana', 'visit'), current: count, longest: count, lastCompletedDate: nullable(isCalendarDate) });
const achievement = object({ id: text, code: text, name: text, description, artworkReference: nullable(text), unlockedAt: instant, xpAtUnlock: count, consistencyDaysAtUnlock: count, averagePercentAtUnlock: percent });
const daily = object({ date: isCalendarDate, timezone: isTimezone, xp: count, completionPercent: percent, complete: bool, perfect: bool, practiceCount: count, practiceMinutes: number,
  categories: object(Object.fromEntries(categories.map(c => [c, object({ complete: bool, completionPercent: percent })]))) });
const snapshot = object({ firebaseUid: text, revision: text, asOf: instant, timezone: isTimezone, lifetimeXp: count, consistencyDays: count, averageCompletionPercent: percent, currentLevel: count,
  levels: array(level), streaks: array(streak), achievements: array(achievement), daily: array(daily) });
export const parseActivity = (value: unknown) => parse<ActivitySubmissionRequest>(value, activity, 'activity evidence');
export const parseCompletion = (value: unknown) => parse<CompletionResponse>(value, completion, 'completion response');
export function parseSource(value: unknown): CompletionSource {
  const source = parse<CompletionSource>(value, object({ kind: one('meditation_session', 'chant_session', 'sadhana_session'), id: text, category: one(...categories), readingUnits: array(readingUnit) }), 'completion source');
  if ((source.kind === 'meditation_session' && source.category !== 'meditation') ||
      (source.kind === 'chant_session' && source.category !== 'japa') ||
      (source.category !== 'scripture_reading' && source.readingUnits.length > 0)) throw new ContractError('Source category mismatch.');
  const keys = source.readingUnits.map(unit => JSON.stringify(unit));
  if (new Set(keys).size !== keys.length) throw new ContractError('Duplicate reading units.');
  return source;
}
export function parseIntent(value: unknown): ActivityIntent {
  if (!record(value) || Object.hasOwn(value, 'idempotencyKey')) throw new ContractError('Invalid resolved intent.');
  const { idempotencyKey: _, ...intent } = parseActivity({ ...value, idempotencyKey: '00000000-0000-4000-8000-000000000000' });
  return intent as ActivityIntent;
}
export const parsePresentationIds = (value: unknown): string[] => {
  const ids = parse<string[]>(value, array(text), 'achievement presentation queue');
  if (new Set(ids).size !== ids.length) throw new ContractError('Duplicate presentation IDs.');
  return ids;
};
export function parsePresentationAcknowledgement(value: unknown, id: string): void {
  if (!object({ id: one(id), acknowledged: one(true) })(value)) throw new ContractError('Invalid presentation acknowledgement.');
}
export function parseProgress(value: unknown): ProgressSnapshot {
  const result = parse<ProgressSnapshot>(value, snapshot, 'progress snapshot');
  const unique = (values: unknown[]) => new Set(values).size === values.length;
  if (!unique(result.levels.map(v => v.level)) || !unique(result.streaks.map(v => v.kind)) ||
      !unique(result.achievements.map(v => v.id)) || !unique(result.achievements.map(v => v.code)) ||
      !unique(result.daily.map(v => v.date)) || result.streaks.some(v => v.current > v.longest) ||
      !result.levels.some(v => v.level === result.currentLevel && v.unlocked)) throw new ContractError('Inconsistent progress snapshot.');
  return result;
}
export function parseProgressQuery(value: unknown): ProgressQuery {
  const query = parse<ProgressQuery>(value, object({ from: isCalendarDate, through: isCalendarDate }), 'progress query');
  if (query.from > query.through) throw new ContractError('Invalid progress date range.');
  return query;
}
