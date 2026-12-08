import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createSadhanaProcessor } from '../server/sadhana/processor';
import { proposedConfiguration } from '../server/sadhana/proposedConfiguration';
import { projectProgress } from '../server/sadhana/projection';
import type { CompletionCommit, CustomerTransaction, HistoricalState, SadhanaRepository, ValidatedSource } from '../server/sadhana/contract';
import type { ActivitySubmissionRequest, ConfirmedCompletion } from '../src/services/sadhana/integration/contracts';
import { parseCompletion, parseProgress } from '../src/services/sadhana/integration/validators';

const customer = { uid: '8a1b7c3d-2e4f-4a6b-8c0d-1e2f3a4b5c6d', authProvider: 'supabase' as const };
const request = (): ActivitySubmissionRequest => ({ version: 1, actor: { provider: 'firebase', uid: customer.uid },
  idempotencyKey: randomUUID(), practiceId: 'practice', sourceSessionId: 'source', category: 'japa', sourceKind: 'chant_session',
  clientCompletedAt: '2000-01-01T00:00:00Z', userTimezone: 'UTC', evidence: { repetitions: 0, targetRepetitions: 108, observedActiveSeconds: 0 } });
function fixture() {
  const config = structuredClone(proposedConfiguration);
  config.approved = true; config.meditationMinimumRatio = 1; config.readingRewardUnit = 'verse'; config.baseXp.scripture_reading = 2;
  const source: ValidatedSource = { kind: 'chant_session', id: 'source', firebaseUid: customer.uid, practiceId: 'practice', category: 'japa',
    closed: true, provenance: 'trusted_session', legacyRewardsReconciled: true, method: 'repetitions', plannedSeconds: 60, verifiedActiveSeconds: 60,
    targetRepetitions: 108, verifiedRepetitions: 108, mediaDurationSeconds: 100, verifiedListenedSeconds: 80, requiredEntries: 1, validatedEntries: 1,
    verifiedReadingUnits: [{ kind: 'verse', chapterId: 'chapter', verseId: 'verse' }] };
  let state = { history: { openingXp: 100, highestUnlockedLevel: 1, historyStartDate: '2026-11-01', historyComplete: true, activities: [], achievements: [], longestStreaks: { japa: 9 } } as HistoricalState,
    commits: [] as CompletionCommit[], requests: {} as Record<string, Awaited<ReturnType<CustomerTransaction['findRequest']>>> };
  let tail = Promise.resolve(); let failCommit = false;
  // Test-only serializable repository. No database, SQL or external network calls.
  const repository: SadhanaRepository = { async transaction(actor, work) {
    assert.deepEqual(actor, customer);
    const preceding = tail; let release!: () => void; tail = new Promise<void>(resolve => { release = resolve; });
    await preceding;
    const draft = structuredClone(state);
    const bind = async (r: ActivitySubmissionRequest, response: ConfirmedCompletion) => { draft.requests[r.idempotencyKey] = { sourceKind: r.sourceKind, sourceId: r.sourceSessionId, practiceId: r.practiceId, category: r.category, response }; };
    try {
      const result = await work({ now: '2026-11-09T00:30:00Z', timezone: 'America/New_York', configuration: config,
        findRequest: async key => draft.requests[key] ?? null,
        findSourceResult: async (kind, id) => draft.commits.find(c => c.activity.sourceKind === kind && c.activity.sourceId === id)?.response ?? null,
        bindRequest: bind, loadSource: async () => structuredClone(source), loadHistory: async () => structuredClone(draft.history),
        commit: async value => { draft.commits.push(value); draft.history.activities.push(value.activity); draft.history.achievements.push(...value.newAchievements);
          draft.history.highestUnlockedLevel = value.snapshot.currentLevel; await bind(value.request, value.response); if (failCommit) throw new Error('simulated commit failure'); },
      });
      state = draft; return result;
    } finally { release(); }
  } };
  return { config, source, processor: createSadhanaProcessor(repository, async () => customer), state: () => state, fail: () => { failCommit = true; } };
}
const rejectsCode = (promise: Promise<unknown>, code: string) => assert.rejects(promise, (e: any) => e.code === code);

test('verified identity is mandatory; owner mismatch and unavailable repository fail closed', async () => {
  const f = fixture(), r = request();
  await rejectsCode(f.processor.submit(undefined, r), 'AUTH_REQUIRED');
  await rejectsCode(f.processor.submit('Bearer token', { ...r, actor: { provider: 'firebase', uid: 'other' } }), 'IDENTITY_MISMATCH');
  f.source.firebaseUid = 'other'; await rejectsCode(f.processor.submit('Bearer token', r), 'SOURCE_NOT_FOUND');
  await rejectsCode(createSadhanaProcessor(null, async () => customer).submit('Bearer token', r), 'DATABASE_CONTRACT_UNVERIFIED');
  assert.equal(f.state().commits.length, 0);
});
test('concurrent duplicate keys and source aliases commit exactly once; retry returns original reward', async () => {
  const f = fixture(), r = request();
  const results = await Promise.all([f.processor.submit('Bearer t', r), f.processor.submit('Bearer t', r), f.processor.submit('Bearer t', { ...r, idempotencyKey: randomUUID() })]);
  assert.equal(f.state().commits.length, 1); assert.equal(results.filter(r => r.replayed).length, 2);
  assert.ok(results.every(r => r.submissionId === results[0].submissionId));
  parseCompletion(results[0]); parseProgress(f.state().commits[0].snapshot);
  await rejectsCode(f.processor.submit('Bearer t', { ...r, sourceSessionId: 'different' }), 'IDEMPOTENCY_CONFLICT');
});
test('client counters and timestamp cannot award XP; verified server evidence and timezone determine result', async () => {
  const f = fixture(), r = request();
  f.source.verifiedRepetitions = 1;
  await rejectsCode(f.processor.submit('Bearer t', { ...r, evidence: { repetitions: 999999, targetRepetitions: 1, observedActiveSeconds: 999999 } }), 'NOT_ELIGIBLE');
  f.source.verifiedRepetitions = 108;
  const result = await f.processor.submit('Bearer t', r);
  assert.equal(result.localPracticeDate, '2026-11-08'); assert.equal(result.timezone, 'America/New_York');
  assert.equal(result.award?.xpAwarded, 10); assert.equal(result.award?.lifetimeXp, 110);
});
test('unapproved configuration, client-writable evidence and unreconciled history cannot activate rewards', async () => {
  const f = fixture(); f.config.approved = false;
  await rejectsCode(f.processor.submit('Bearer t', request()), 'CONFIGURATION_UNAPPROVED'); f.config.approved = true;
  f.source.provenance = 'client_report'; await rejectsCode(f.processor.submit('Bearer t', request()), 'SOURCE_UNVERIFIED'); f.source.provenance = 'trusted_session';
  f.source.legacyRewardsReconciled = false; await rejectsCode(f.processor.submit('Bearer t', request()), 'SOURCE_UNVERIFIED'); f.source.legacyRewardsReconciled = true;
  f.state().history.historyComplete = false; await rejectsCode(f.processor.submit('Bearer t', request()), 'HISTORY_UNVERIFIED');
});
test('commit failure rolls back event, request, projection and unlocks', async () => {
  const f = fixture(), before = structuredClone(f.state()); f.fail();
  await assert.rejects(f.processor.submit('Bearer t', request()), /commit failure/); assert.deepEqual(f.state(), before);
});
test('repeated category is capped without erasing existing XP, longest streak or unlocked level', async () => {
  const f = fixture(); f.state().history.highestUnlockedLevel = 3;
  const first = await f.processor.submit('Bearer t', request());
  f.source.id = 'second'; const second = await f.processor.submit('Bearer t', { ...request(), sourceSessionId: 'second' });
  assert.equal(second.award, null); const snapshot = f.state().commits[1].snapshot;
  assert.equal(snapshot.lifetimeXp, first.award?.lifetimeXp); assert.equal(snapshot.currentLevel, 3);
  assert.equal(snapshot.streaks.find(s => s.kind === 'japa')?.longest, 9);
  assert.equal(snapshot.daily.find(d => d.date === '2026-11-08')?.completionPercent, 35);
});
test('server measured mantra threshold rejects playback claims below 80 percent', async () => {
  const f = fixture(); Object.assign(f.source, { kind: 'sadhana_session', category: 'mantra', method: 'listening', verifiedListenedSeconds: 79 });
  const r: ActivitySubmissionRequest = { ...request(), category: 'mantra', sourceKind: 'sadhana_session', evidence: { method: 'audio', mediaId: 'media', observedListenedSeconds: 100, durationSeconds: 100 } };
  await rejectsCode(f.processor.submit('Bearer t', r), 'NOT_ELIGIBLE'); f.source.verifiedListenedSeconds = 80;
  assert.equal((await f.processor.submit('Bearer t', r)).status, 'confirmed');
});
test('reading stays outside daily weights; same content cannot be credited through another source', async () => {
  const f = fixture(); Object.assign(f.source, { kind: 'sadhana_session', category: 'scripture_reading', method: 'reading' });
  const r: ActivitySubmissionRequest = { ...request(), category: 'scripture_reading', sourceKind: 'sadhana_session', evidence: { method: 'explicit_completion', scriptureId: 'book', completedUnits: f.source.verifiedReadingUnits } };
  await f.processor.submit('Bearer t', r);
  assert.equal(f.state().commits[0].snapshot.daily[0].completionPercent, 0);
  f.source.id = 'second'; await rejectsCode(f.processor.submit('Bearer t', { ...r, idempotencyKey: randomUUID(), sourceSessionId: 'second' }), 'READING_ALREADY_RECORDED');
});
test('missed days reset current streak without reducing historical XP or permanent unlocks; XP alone cannot level up', () => {
  const f = fixture(); f.state().history.openingXp = 100000;
  const snapshot = projectProgress(customer, f.state().history, f.config, '2026-11-09T10:00:00Z', 'Asia/Kolkata');
  assert.equal(snapshot.currentLevel, 1); assert.equal(snapshot.lifetimeXp, 100000); assert.equal(snapshot.consistencyDays, 0);
  assert.equal(snapshot.levels.length, 10); assert.equal(snapshot.levels[9].eligible, false);
});

test('meditation duration and validated gratitude entries are checked independently of client claims', async () => {
  const f = fixture(); Object.assign(f.source, { kind: 'meditation_session', category: 'meditation', method: 'duration', verifiedActiveSeconds: 59 });
  const meditation: ActivitySubmissionRequest = { ...request(), category: 'meditation', sourceKind: 'meditation_session', evidence: { sourceVersion: 1, plannedSeconds: 60, observedActiveSeconds: 60, method: 'timer' } };
  await rejectsCode(f.processor.submit('Bearer t', meditation), 'NOT_ELIGIBLE'); f.source.verifiedActiveSeconds = 60;
  await f.processor.submit('Bearer t', meditation);
  Object.assign(f.source, { id: 'gratitude', kind: 'sadhana_session', category: 'gratitude', method: 'entries', validatedEntries: 0 });
  const gratitude: ActivitySubmissionRequest = { ...request(), sourceSessionId: 'gratitude', category: 'gratitude', sourceKind: 'sadhana_session', evidence: { method: 'entries', submittedEntryCount: 99 } };
  await rejectsCode(f.processor.submit('Bearer t', gratitude), 'NOT_ELIGIBLE'); f.source.validatedEntries = 1;
  await f.processor.submit('Bearer t', gratitude); assert.equal(f.state().commits.length, 2);
});

test('calendar streaks survive DST; a missed day retains balance, longest streak and permanent achievement', async () => {
  const f = fixture(); await f.processor.submit('Bearer t', request());
  const template = f.state().history.activities[0];
  const history = structuredClone(f.state().history); history.openingXp = 1000;
  history.activities = ['2026-10-31', '2026-11-01', '2026-11-02'].flatMap((date, index) => (['meditation', 'japa'] as const).map(category => ({ ...template, category, sourceId: `${index}-${category}`, localDate: date })));
  history.historyStartDate = '2026-10-31';
  const active = projectProgress(customer, history, f.config, '2026-11-03T04:59:59Z', 'America/New_York');
  assert.equal(active.consistencyDays, 3); assert.equal(active.averageCompletionPercent, 70); assert.equal(active.currentLevel, 2);
  history.highestUnlockedLevel = 2;
  history.achievements = [{ id: 'old', code: 'level-2', name: 'Saved achievement', description: 'Preserved', artworkReference: null, unlockedAt: '2026-11-02T23:00:00Z', xpAtUnlock: 1000, consistencyDaysAtUnlock: 3, averagePercentAtUnlock: 70 }];
  const original = structuredClone(history);
  const missed = projectProgress(customer, history, f.config, '2026-11-04T05:00:00Z', 'America/New_York');
  assert.equal(missed.consistencyDays, 0); assert.equal(missed.currentLevel, 2); assert.equal(missed.lifetimeXp, active.lifetimeXp);
  assert.equal(missed.streaks.find(s => s.kind === 'sadhana')?.longest, 3); assert.deepEqual(missed.achievements, history.achievements);
  assert.deepEqual(history, original);
});
