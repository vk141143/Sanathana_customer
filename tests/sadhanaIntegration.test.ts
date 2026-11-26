import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AccountContext, ActivityIntent, CompletionResponse, ProgressSnapshot } from '../src/services/sadhana/integration/contracts';
import { categories } from '../src/services/sadhana/integration/contracts';
import { parseActivity, parseCompletion, parseProgress } from '../src/services/sadhana/integration/validators';
import { createActivityService, createProgressReader, TransportFailure } from '../src/services/sadhana/integration/service';
import { createMockTransport } from '../src/services/sadhana/integration/mockTransport';
import { progressPresentation, submissionPresentation } from '../src/services/sadhana/integration/adapters';
import { dateInTimezone, shiftCalendarDate } from '../src/services/sadhana/integration/timezone';

const key = '10000000-0000-4000-8000-000000000001';
const account: AccountContext = { uid: 'firebase-a', revision: '1' };
const intent: ActivityIntent = {
  version: 1, actor: { provider: 'firebase', uid: account.uid }, practiceId: 'practice-a', sourceSessionId: 'source-a',
  clientCompletedAt: '2026-11-09T10:00:00Z', userTimezone: 'Asia/Kolkata',
  category: 'japa', sourceKind: 'chant_session', evidence: { repetitions: 1, targetRepetitions: 108, observedActiveSeconds: 2 },
};
const confirmed: CompletionResponse = { status: 'confirmed', submissionId: 'submission-a', replayed: false,
  award: { xpEventId: 'event-a', xpAwarded: 10, lifetimeXp: 20, dailyXp: 10 },
  localPracticeDate: '2026-11-09', timezone: 'Asia/Kolkata', progressRevision: '2', newlyUnlockedAchievementIds: [] };
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}
function fixture(overrides: Parameters<typeof createMockTransport>[0] = {}) {
  let current: AccountContext | null = { ...account }, time = 0, generated = 0;
  const service = createActivityService({ transport: createMockTransport(overrides), account: () => current, now: () => time, key: () => { generated++; return key; } });
  return { service, tick: () => { time += 60000; }, switch: (v: AccountContext | null) => { current = v; }, generated: () => generated };
}
test('duplicate callbacks generate one key and coalesce in-flight completion; successful replay is not accumulated', async () => {
  const gate = deferred<unknown>(); let submissions = 0;
  const f = fixture({ submit: async () => { submissions++; return gate.promise; } });
  const first = f.service.prepare(intent), second = f.service.prepare(structuredClone(intent));
  assert.equal(first.idempotencyKey, second.idempotencyKey); assert.equal(f.generated(), 1);
  const a = f.service.submit(key), b = f.service.submit(key);
  assert.equal(a, b); gate.resolve(confirmed);
  assert.deepEqual(await a, { status: 'result', response: confirmed });
  assert.deepEqual(await f.service.submit(key), await b); assert.equal(submissions, 1);
});
test('ambiguous timeout reconciles committed success before retrying any write', async () => {
  let submissions = 0, reconciliations = 0;
  const f = fixture({ submit: async () => { submissions++; throw new TransportFailure('timeout', true); }, reconcile: async received => { assert.equal(received, key); reconciliations++; return { ...confirmed, replayed: true }; } });
  f.service.prepare(intent);
  assert.equal((await f.service.submit(key)).status, 'waiting');
  await f.service.submit(key); assert.equal(reconciliations, 0);
  f.tick(); const result = await f.service.submit(key);
  assert.equal(result.status, 'result'); assert.equal(submissions, 1); assert.equal(reconciliations, 1);
});
test('retry reuses identical request after authoritative not-found reconciliation; no tokens are queued', async () => {
  const seen: unknown[] = [];
  const f = fixture({ submit: async request => { seen.push(request); if (seen.length === 1) throw new TransportFailure('offline', true); return confirmed; } });
  f.service.prepare(intent); await f.service.submit(key); f.tick(); await f.service.submit(key);
  assert.deepEqual(seen[0], seen[1]); assert.doesNotMatch(JSON.stringify(seen), /accessToken|authorization|Bearer/);
});
test('account switch hides old result, prevents retries as another account, and requires reconciliation on return', async () => {
  const gate = deferred<unknown>(); let submits = 0, reconciles = 0;
  const f = fixture({ submit: async () => { submits++; return gate.promise; }, reconcile: async () => { reconciles++; return confirmed; } });
  f.service.prepare(intent); const pending = f.service.submit(key);
  f.switch({ uid: 'firebase-b', revision: '2' }); gate.resolve(confirmed);
  assert.equal((await pending).status, 'account_changed');
  assert.throws(() => f.service.submit(key), /account/); assert.throws(() => f.service.state(key), /account/);
  f.switch({ ...account, revision: '3' }); f.tick(); assert.equal((await f.service.submit(key)).status, 'result');
  assert.equal(submits, 1); assert.equal(reconciles, 1);
});
test('A -> B -> A during a request is detected by auth revision', async () => {
  const gate = deferred<unknown>(); const f = fixture({ submit: async () => gate.promise });
  f.service.prepare(intent); const pending = f.service.submit(key);
  f.switch({ ...account, revision: '3' }); gate.resolve(confirmed);
  assert.equal((await pending).status, 'account_changed');
});
test('bounded retries stop after four attempts; pending is reconciled without duplicate submission', async () => {
  let submits = 0, reconciles = 0;
  const pending = { status: 'pending', submissionId: 'pending', retryAfterMs: 1000 };
  const f = fixture({ submit: async () => { submits++; return pending; }, reconcile: async () => { reconciles++; return pending; } });
  f.service.prepare(intent);
  for (let i = 0; i < 8; i++) { await f.service.submit(key); f.tick(); }
  assert.equal(submits, 1); assert.equal(reconciles, 3);
  const state = f.service.state(key); assert.equal(state.status, 'waiting');
  if (state.status === 'waiting') assert.equal(state.exhausted, true);
});
test('evidence changes cannot reuse the source; caller mutation does not alter queued request', async () => {
  const f = fixture(); const request = f.service.prepare(intent);
  request.actor.uid = 'intruder';
  assert.equal(f.service.prepare(intent).actor.uid, account.uid);
  assert.throws(() => f.service.prepare({ ...intent, practiceId: 'other' }), /different evidence/);
});
test('runtime validation rejects invalid evidence, category, timezone, dates, unknown fields and arbitrary XP', () => {
  const base = { ...intent, idempotencyKey: key };
  for (const invalid of [
    { ...base, category: 'visit' }, { ...base, userTimezone: '' }, { ...base, userTimezone: 'Mars/Olympus' },
    { ...base, clientCompletedAt: '2026-02-30T10:00:00Z' },
    { ...base, evidence: { ...intent.evidence, repetitions: -1 } },
    { ...base, evidence: { ...intent.evidence, repetitions: NaN } },
    { ...base, evidence: { ...intent.evidence, repetitions: 1.5 } },
    { ...base, accessToken: 'secret' }, { ...base, xpAwarded: 999 },
    { ...base, sourceKind: 'meditation_session' },
  ]) assert.throws(() => parseActivity(invalid));
  const { userTimezone: _, ...missing } = base; assert.throws(() => parseActivity(missing));
});
test('all five evidence categories validate without imposing future reward thresholds', () => {
  const { category: _, sourceKind: __, evidence: ___, ...base } = { ...intent, idempotencyKey: key };
  const variants = [
    { category: 'meditation', sourceKind: 'meditation_session', evidence: { method: 'timer', sourceVersion: 0, plannedSeconds: 300, observedActiveSeconds: 1 } },
    { category: 'japa', sourceKind: 'chant_session', evidence: { repetitions: 0, targetRepetitions: 108, observedActiveSeconds: 0 } },
    { category: 'mantra', sourceKind: 'sadhana_session', evidence: { method: 'audio', mediaId: 'audio', observedListenedSeconds: 1, durationSeconds: 100 } },
    { category: 'gratitude', sourceKind: 'sadhana_session', evidence: { method: 'entries', submittedEntryCount: 0 } },
    { category: 'scripture_reading', sourceKind: 'sadhana_session', evidence: { method: 'explicit_completion', scriptureId: 'gita', completedUnits: [] } },
  ];
  for (const variant of variants) assert.equal(parseActivity({ ...base, ...variant }).category, variant.category);
});
test('DST transitions, midnight and leap-day arithmetic use the explicit timezone', () => {
  assert.equal(dateInTimezone('2026-03-08T06:59:59Z', 'America/New_York'), '2026-03-08');
  assert.equal(dateInTimezone('2026-03-08T07:00:00Z', 'America/New_York'), '2026-03-08');
  assert.equal(dateInTimezone('2026-11-01T05:30:00Z', 'America/New_York'), '2026-11-01');
  assert.equal(dateInTimezone('2026-11-01T06:30:00Z', 'America/New_York'), '2026-11-01');
  assert.equal(dateInTimezone('2026-11-09T18:29:59Z', 'Asia/Kolkata'), '2026-11-09');
  assert.equal(dateInTimezone('2026-11-09T18:30:00Z', 'Asia/Kolkata'), '2026-11-10');
  assert.equal(shiftCalendarDate('2024-03-01', -1), '2024-02-29');
  assert.equal(shiftCalendarDate('2026-03-08', 1), '2026-03-09');
  assert.throws(() => shiftCalendarDate('2026-02-30', 1));
});
test('saving, pending, rejected and unavailable display no earned XP; completion and reward are distinct', async () => {
  const rejected: CompletionResponse = { status: 'rejected', code: 'INVALID_SOURCE', message: 'Source rejected.', retryable: false };
  const f = fixture({ submit: async () => rejected }); f.service.prepare(intent);
  const state = await f.service.submit(key); assert.equal(submissionPresentation(state).kind, 'rejected');
  for (const value of [
    submissionPresentation({ status: 'saving' }),
    submissionPresentation({ status: 'waiting', attempts: 1, retryAt: 1000, exhausted: false }),
    submissionPresentation(state), submissionPresentation({ status: 'unavailable', message: 'offline' }),
    submissionPresentation({ status: 'result', response: { ...confirmed, award: null } }),
  ]) assert.equal(value.earnedXp, null);
  assert.equal(submissionPresentation({ status: 'result', response: confirmed }).earnedXp, 10);
  assert.equal(submissionPresentation({ status: 'result', response: { ...confirmed, award: null } }).kind, 'completed');
});
test('malformed response cannot become an earned reward', async () => {
  const f = fixture({ submit: async () => ({ ...confirmed, award: { xpAwarded: 999 } }) });
  f.service.prepare(intent); assert.equal((await f.service.submit(key)).status, 'unavailable');
  assert.throws(() => parseCompletion({ status: 'pending', submissionId: 'a', retryAfterMs: -1 }));
});
const snapshot: ProgressSnapshot = {
  firebaseUid: account.uid, revision: '1', asOf: '2026-11-09T10:00:00Z', timezone: 'Asia/Kolkata',
  lifetimeXp: 100000, consistencyDays: 0, averageCompletionPercent: 0, currentLevel: 1,
  levels: [{ level: 1, name: 'Temple Entrance', unlocked: true, eligible: true, requiredXp: 0, requiredConsistencyDays: 0, requiredAveragePercent: 0 }],
  streaks: [{ kind: 'sadhana', current: 0, longest: 3, lastCompletedDate: null }], achievements: [],
  daily: [{ date: '2026-11-09', timezone: 'Asia/Kolkata', xp: 0, completionPercent: 0, complete: false, perfect: false, practiceCount: 0, practiceMinutes: 0,
    categories: Object.fromEntries(categories.map(c => [c, { complete: false, completionPercent: 0 }])) as ProgressSnapshot['daily'][number]['categories'] }],
};
test('progress adapters preserve server level rather than deriving it from XP; missing dates remain missing', () => {
  const model = progressPresentation(snapshot, '2026-11-09');
  assert.equal(model.levelCard?.current.level, 1); assert.equal(model.legacyOverview?.current_xp, 100000);
  assert.equal(progressPresentation(snapshot, '2026-11-10').tracker?.today, null);
  assert.equal(progressPresentation(null, '2026-11-09').legacyOverview, null);
});
test('progress reader validates outgoing range, missing data, incoming owner and nested values', async () => {
  const query = { from: '2026-11-01', through: '2026-11-09' };
  assert.equal((await createProgressReader(createMockTransport(), () => account).read(query)).status, 'unavailable');
  assert.equal((await createProgressReader(createMockTransport({ read: async () => snapshot }), () => account).read(query)).status, 'available');
  assert.equal((await createProgressReader(createMockTransport({ read: async () => ({ ...snapshot, firebaseUid: 'other' }) }), () => account).read(query)).status, 'unavailable');
  await assert.rejects(createProgressReader(createMockTransport(), () => account).read({ ...query, from: '2026-12-01' }));
  assert.throws(() => parseProgress({ ...snapshot, streaks: [{ ...snapshot.streaks[0], current: 10 }] }));
  assert.throws(() => parseProgress({ ...snapshot, daily: [{ ...snapshot.daily[0], xp: -1 }] }));
});
test('progress received after account switching is discarded', async () => {
  const gate = deferred<unknown>(); let current = account;
  const reader = createProgressReader(createMockTransport({ read: async () => gate.promise }), () => current);
  const pending = reader.read({ from: '2026-11-01', through: '2026-11-09' });
  current = { uid: 'other', revision: '2' }; gate.resolve(snapshot);
  assert.equal((await pending).status, 'account_changed');
});
