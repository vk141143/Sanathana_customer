import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PracticeCategory, SadhanaPractice } from '../src/services/sadhana/practiceCatalog';
import {
  createPracticeSessionStore,
  restorePracticeProgress,
  type CustomerPracticeSession,
} from '../src/services/sadhana/practiceSessions';

function practice(id: string, category: PracticeCategory): SadhanaPractice {
  return {
    id, name: id, slug: id, subtitle: null, description: null, category,
    instructions: null, difficulty: null, practice_mode: null, target_type: null,
    target_count: null, target_unit: null, duration_minutes: null, completion_rule: 'manual',
    time_of_day: null, is_featured: false, benefits: [], tags: [], category_config: {},
    cover_image_url: null, guided_audio_url: null, ambient_audio_url: null, media_type: null,
    media_url: null, display_order: 0, is_active: true, archived_at: null,
  };
}

function memoryDatabase(getAuthenticatedUid: () => string | null) {
  const rows: CustomerPracticeSession[] = [];
  const db = {
    from(table: string) {
      assert.equal(table, 'customer_sadhana_practice_sessions');
      const filters: Record<string, unknown> = {};
      let action: 'select' | 'insert' | 'update' = 'select';
      let values: Record<string, unknown> = {};
      let rangeStart = 0;
      let rangeEnd = Number.MAX_SAFE_INTEGER;
      const query: Record<string, (...args: never[]) => unknown> = {};
      query.select = (() => query) as never;
      query.eq = ((column: string, value: unknown) => { filters[column] = value; return query; }) as never;
      query.order = (() => query) as never;
      query.limit = (() => query) as never;
      query.range = ((start: number, end: number) => { rangeStart = start; rangeEnd = end; return query; }) as never;
      query.insert = ((input: Record<string, unknown>) => { action = 'insert'; values = input; return query; }) as never;
      query.update = ((input: Record<string, unknown>) => { action = 'update'; values = input; return query; }) as never;
      query.maybeSingle = (async () => {
        const uid = getAuthenticatedUid();
        if (action === 'insert') {
          if (!uid || values.firebase_uid !== uid) return { data: null, error: { code: '42501' } };
          const created = {
            id: `row-${rows.length + 1}`,
            client_session_key: String(values.client_session_key),
            status: 'in_progress',
            started_at: new Date().toISOString(),
            completed_at: null,
            elapsed_seconds: 0,
            repetition_count: 0,
            mala_count: 0,
            submitted_entries: 0,
            reflection_entries: [],
            audio_progress_seconds: 0,
            audio_completed: false,
            manually_completed: false,
            scripture_reference: null,
            reading_progress: null,
            ...values,
          } as CustomerPracticeSession;
          rows.push(created);
          return { data: created, error: null };
        }
        const ownedRows = rows.filter(row => row.firebase_uid === uid &&
          Object.entries(filters).every(([key, value]) => row[key as keyof CustomerPracticeSession] === value));
        if (action === 'update') {
          const row = ownedRows.find(item => item.id === filters.id);
          if (!row) return { data: null, error: null };
          Object.assign(row, values);
          return { data: row, error: null };
        }
        return { data: ownedRows.sort((a, b) => b.started_at.localeCompare(a.started_at))[0] ?? null, error: null };
      }) as never;
      query.single = (async () => query.maybeSingle()) as never;
      query.then = ((resolve: (result: { data: CustomerPracticeSession[]; error: null }) => unknown) => {
        const uid = getAuthenticatedUid();
        const matchingRows = rows.filter(row => row.firebase_uid === uid &&
          Object.entries(filters).every(([key, value]) => row[key as keyof CustomerPracticeSession] === value));
        matchingRows.sort((a, b) => b.started_at.localeCompare(a.started_at));
        return Promise.resolve({ data: matchingRows.slice(rangeStart, rangeEnd + 1), error: null }).then(resolve);
      }) as never;
      return query;
    },
  };
  return { db: db as unknown as SupabaseClient, rows };
}

test('progress survives store recreation and completed state restores', async () => {
  let uid: string | null = 'firebase-user-a';
  const { db } = memoryDatabase(() => uid);
  const firstVisit = createPracticeSessionStore(() => db, async () => uid ? { uid } : null);
  const selectedPractice = practice('practice-japa', 'japa');
  const session = await firstVisit.loadOrStart(selectedPractice);
  const completed = await firstVisit.save(selectedPractice, session, {
    elapsedSeconds: 240,
    repetitions: 108,
    malaCount: 1,
    submittedEntries: 0,
    reflectionEntries: [],
    audioProgressSeconds: 0,
    audioCompleted: false,
    manuallyCompleted: true,
    readingProgress: null,
  }, 'completed');
  assert.equal(completed.status, 'completed');

  const afterRefresh = createPracticeSessionStore(() => db, async () => uid ? { uid } : null);
  const restored = await afterRefresh.loadOrStart(selectedPractice);
  assert.equal(restored.id, session.id);
  assert.deepEqual(restorePracticeProgress(restored), {
    elapsedSeconds: 240,
    repetitions: 108,
    malaCount: 1,
    submittedEntries: 0,
    reflectionEntries: [],
    audioProgressSeconds: 0,
    audioCompleted: false,
    manuallyCompleted: true,
    readingProgress: null,
  });
  assert.equal(restored.firebase_uid, 'firebase-user-a');
});

test('practice IDs do not share counters, reflections, audio or scripture progress', async () => {
  let uid: string | null = 'firebase-user-a';
  const { db } = memoryDatabase(() => uid);
  const store = createPracticeSessionStore(() => db, async () => uid ? { uid } : null);
  const japa = practice('practice-japa', 'japa');
  const mantra = practice('practice-mantra', 'mantra');
  const japaSession = await store.loadOrStart(japa);
  await store.save(japa, japaSession, {
    elapsedSeconds: 30, repetitions: 27, malaCount: 0, submittedEntries: 0,
    reflectionEntries: [], audioProgressSeconds: 0, audioCompleted: false, manuallyCompleted: false, readingProgress: null,
  }, 'in_progress');
  const mantraSession = await store.loadOrStart(mantra);
  await store.save(mantra, mantraSession, {
    elapsedSeconds: 65, repetitions: 0, malaCount: 0, submittedEntries: 0,
    reflectionEntries: [], audioProgressSeconds: 63, audioCompleted: true, manuallyCompleted: false, readingProgress: null,
  }, 'in_progress');
  assert.equal((await store.loadOrStart(japa)).repetition_count, 27);
  assert.equal((await store.loadOrStart(mantra)).audio_completed, true);

  const gratitude = practice('practice-gratitude', 'gratitude');
  const reflectionSession = await store.loadOrStart(gratitude);
  const savedReflection = await store.save(gratitude, reflectionSession, {
    elapsedSeconds: 0, repetitions: 0, malaCount: 0, submittedEntries: 1,
    reflectionEntries: ['A peaceful morning.'], audioProgressSeconds: 0, audioCompleted: false, manuallyCompleted: true, readingProgress: null,
  }, 'completed');
  assert.deepEqual(savedReflection.reflection_entries, ['A peaceful morning.']);

  const scripture = practice('practice-scripture', 'scripture_reading');
  const readingSession = await store.loadOrStart(scripture);
  const savedReading = await store.save(scripture, readingSession, {
    elapsedSeconds: 90, repetitions: 0, malaCount: 0, submittedEntries: 0,
    reflectionEntries: [], audioProgressSeconds: 0, audioCompleted: false, manuallyCompleted: true,
    readingProgress: { scripture_id: 'gita', chapter_id: 'chapter-2', verse_number: 14, language: 'en' },
  }, 'completed');
  assert.equal(savedReading.reading_progress?.verse_number, 14);
  assert.equal(new Set([japaSession.id, mantraSession.id, reflectionSession.id, readingSession.id]).size, 4);
});

test('history is scoped to the practice and paginated without dropping older sessions', async () => {
  let uid: string | null = 'firebase-user-a';
  const { db } = memoryDatabase(() => uid);
  const store = createPracticeSessionStore(() => db, async () => uid ? { uid } : null);
  const selectedPractice = practice('practice-japa', 'japa');
  let session = await store.loadOrStart(selectedPractice);
  for (let index = 0; index < 21; index += 1) {
    await store.save(selectedPractice, session, {
      elapsedSeconds: index,
      repetitions: index * 108,
      malaCount: index,
      submittedEntries: 0,
      reflectionEntries: [],
      audioProgressSeconds: 0,
      audioCompleted: false,
      manuallyCompleted: true,
      readingProgress: null,
    }, 'completed');
    if (index < 20) session = await store.startNew(selectedPractice);
  }
  const otherPractice = practice('another-japa', 'japa');
  await store.loadOrStart(otherPractice);

  const firstPage = await store.loadHistory(selectedPractice);
  const secondPage = await store.loadHistory(selectedPractice, 1);
  assert.equal(firstPage.sessions.length, 20);
  assert.equal(firstPage.hasMore, true);
  assert.equal(secondPage.sessions.length, 1);
  assert.equal(secondPage.hasMore, false);
  assert.ok([...firstPage.sessions, ...secondPage.sessions].every(item => item.practice_id === selectedPractice.id));
});

test('a different signed-in Firebase identity cannot load or update another user session', async () => {
  let uid: string | null = 'firebase-user-a';
  const { db } = memoryDatabase(() => uid);
  const practiceJapa = practice('practice-japa', 'japa');
  const ownerStore = createPracticeSessionStore(() => db, async () => uid ? { uid } : null);
  const ownerSession = await ownerStore.loadOrStart(practiceJapa);
  uid = null;
  await assert.rejects(ownerStore.loadOrStart(practiceJapa), /Sign in/);
  uid = 'firebase-user-b';
  const otherStore = createPracticeSessionStore(() => db, async () => uid ? { uid } : null);
  const otherSession = await otherStore.loadOrStart(practiceJapa);
  assert.notEqual(otherSession.id, ownerSession.id);
  await assert.rejects(otherStore.save(practiceJapa, ownerSession, {
    elapsedSeconds: 0, repetitions: 1, malaCount: 0, submittedEntries: 0,
    reflectionEntries: [], audioProgressSeconds: 0, audioCompleted: false, manuallyCompleted: false, readingProgress: null,
  }, 'in_progress'), /ownership or practice/);
});
