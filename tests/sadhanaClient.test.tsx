import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createSadhanaClient } from '../src/services/sadhana/integration/client';
import type { ActivityIntent, CompletionSource, SadhanaGateway, ProgressSnapshot } from '../src/services/sadhana/integration/contracts';
import { UnifiedSadhanaProvider } from '../src/components/sadhana/UnifiedSadhanaContext';
import { CompletionFeedback, ConfirmedOverview, IntegrationNotice } from '../src/components/sadhana/UnifiedProgress';

const source: CompletionSource = { kind: 'chant_session', id: 'session', category: 'japa', readingUnits: [] };
const intent: ActivityIntent = { version: 1, actor: { provider: 'firebase', uid: 'a' }, sourceKind: 'chant_session', sourceSessionId: 'session', practiceId: 'p',
  category: 'japa', clientCompletedAt: '2026-11-09T00:00:00Z', userTimezone: 'Asia/Kolkata', evidence: { repetitions: 108, targetRepetitions: 108, observedActiveSeconds: 60 } };
const snapshot: ProgressSnapshot = { firebaseUid: 'a', revision: '1', asOf: '2026-11-09T00:00:00Z', timezone: 'Asia/Kolkata', lifetimeXp: 1000, consistencyDays: 1,
  averageCompletionPercent: 70, currentLevel: 1, levels: [{ level: 1, name: 'Beginner', unlocked: true, eligible: true, requiredXp: 0, requiredConsistencyDays: 1, requiredAveragePercent: 30 }], streaks: [], daily: [], achievements: [] };
const gateway = (overrides: Partial<SadhanaGateway> = {}): SadhanaGateway => ({ prepareSource: async () => intent, submit: async () => ({ status: 'pending', submissionId: 's', retryAfterMs: 1000 }),
  reconcile: async () => null, read: async () => snapshot, overview: async () => snapshot, pendingPresentations: async () => [], acknowledgePresentation: async id => ({ id, acknowledged: true }), ...overrides });
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
function markup(client: ReturnType<typeof createSadhanaClient>, children: React.ReactNode) {
  return renderToStaticMarkup(<UnifiedSadhanaProvider client={client} subscribeAuth={() => () => {}}>{children}</UnifiedSadhanaProvider>);
}
test('unconfigured client labels unavailable, keeps saved candidate and never fabricates progress', async () => {
  const client = createSadhanaClient(null); client.setAccount('a');
  assert.equal((await client.complete(source, 'a')).status, 'unavailable'); assert.equal(client.getSnapshot().snapshot, null);
  assert.match(markup(client, <><IntegrationNotice/><CompletionFeedback source={source} ownerUid="a"/></>), /not available yet/);
});
test('duplicate screen callbacks resolve once and submit once; pending UI shows no earned reward', async () => {
  let prepares = 0, submits = 0; const gate = deferred<unknown>();
  const client = createSadhanaClient(gateway({ prepareSource: async () => { prepares++; return gate.promise; }, submit: async () => { submits++; return { status: 'pending', submissionId: 's', retryAfterMs: 1000 }; } }));
  client.setAccount('a'); const first = client.complete(source, 'a'), second = client.complete(source, 'a');
  gate.resolve(intent); await Promise.all([first, second]); assert.equal(prepares, 1); assert.equal(submits, 1);
  const html = markup(client, <CompletionFeedback source={source} ownerUid="a"/>);
  assert.doesNotMatch(html, /\+\d+ XP|XP earned/); assert.match(html, /confirmation/i);
});
test('account change during source resolution cannot submit as another customer', async () => {
  const gate = deferred<unknown>(); let submits = 0;
  const client = createSadhanaClient(gateway({ prepareSource: async () => gate.promise, submit: async () => { submits++; return null; } }));
  client.setAccount('a'); const pending = client.complete(source, 'a'); client.setAccount('b'); gate.resolve(intent);
  assert.equal((await pending).status, 'account_changed'); assert.equal(submits, 0); assert.deepEqual(client.getSnapshot().submissions, {});
  assert.equal((await client.complete(source, 'a')).status, 'account_changed');
});
test('mismatched resolved source and wrong-owner snapshot are rejected', async () => {
  let submits = 0;
  const client = createSadhanaClient(gateway({ prepareSource: async () => ({ ...intent, sourceSessionId: 'other' }), overview: async () => ({ ...snapshot, firebaseUid: 'other' }), submit: async () => { submits++; return null; } }));
  client.setAccount('a'); await tick();
  assert.equal(client.getSnapshot().status, 'unavailable'); assert.equal((await client.complete(source, 'a')).status, 'unavailable'); assert.equal(submits, 0);
});
test('missing data is unavailable, never zeroed earned progress; confirmed UI uses server level', async () => {
  const client = createSadhanaClient(gateway({ overview: async () => null })); client.setAccount('a'); await tick();
  assert.match(markup(client, <ConfirmedOverview/>), /temporarily unavailable/);
  const ready = createSadhanaClient(gateway()); ready.setAccount('a'); await tick();
  const html = markup(ready, <ConfirmedOverview/>); assert.match(html, /Beginner/); assert.match(html, /1,000 XP/);
});
test('unlock queue requires persisted acknowledgement and does not replay acknowledged IDs', async () => {
  const unlock = { id: 'unlock', code: 'level-1', name: 'Beginner', description: 'First milestone', artworkReference: null, unlockedAt: snapshot.asOf, xpAtUnlock: 1000, consistencyDaysAtUnlock: 1, averagePercentAtUnlock: 70 };
  let fail = true;
  const client = createSadhanaClient(gateway({ overview: async () => ({ ...snapshot, achievements: [unlock] }), pendingPresentations: async () => ['unlock'],
    acknowledgePresentation: async id => { if (fail) throw new Error('offline'); return { id, acknowledged: true }; } }));
  client.setAccount('a'); await tick(); assert.equal(client.getSnapshot().presentations.length, 1);
  assert.equal(await client.acknowledge('unlock'), false); assert.equal(client.getSnapshot().presentations.length, 1);
  fail = false; assert.equal(await client.acknowledge('unlock'), true); await client.refresh(); assert.equal(client.getSnapshot().presentations.length, 0);
});
