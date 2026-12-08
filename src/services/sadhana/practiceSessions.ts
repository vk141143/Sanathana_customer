import { type SupabaseClient } from '@supabase/supabase-js';
import type { ReadingProgress } from '../../types';
import type { PracticeCategory, SadhanaPractice } from './practiceCatalog';

export type PracticeSessionStatus = 'in_progress' | 'completed' | 'abandoned';

export interface CustomerPracticeSession {
  id: string;
  firebase_uid: string | null;
  customer_id: string | null;
  practice_id: string;
  category: PracticeCategory;
  client_session_key: string;
  status: PracticeSessionStatus;
  started_at: string;
  completed_at: string | null;
  elapsed_seconds: number;
  repetition_count: number;
  mala_count: number;
  submitted_entries: number;
  reflection_entries: string[];
  audio_progress_seconds: number;
  audio_completed: boolean;
  manually_completed: boolean;
  scripture_reference: Record<string, unknown> | null;
  reading_progress: ReadingProgress | null;
}

export interface PracticeSessionProgress {
  elapsedSeconds: number;
  repetitions: number;
  malaCount: number;
  submittedEntries: number;
  reflectionEntries: string[];
  audioProgressSeconds: number;
  audioCompleted: boolean;
  manuallyCompleted: boolean;
  readingProgress: ReadingProgress | null;
}

export interface PracticeSessionHistoryPage {
  sessions: CustomerPracticeSession[];
  hasMore: boolean;
}

export type CustomerHistoryCategory = Exclude<PracticeCategory, 'meditation'>;

export interface CustomerPracticeActivity {
  id: string;
  firebase_uid: string | null;
  customer_id: string | null;
  practice_id: string;
  category: CustomerHistoryCategory;
  status: PracticeSessionStatus;
  started_at: string;
  completed_at: string | null;
  elapsed_seconds: number;
  repetition_count: number;
  mala_count: number;
  submitted_entries: number;
  audio_progress_seconds: number;
  audio_completed: boolean;
  manually_completed: boolean;
  scripture_reference: Record<string, unknown> | null;
  reading_progress: ReadingProgress | null;
}

export interface CustomerPracticeActivityPage {
  sessions: CustomerPracticeActivity[];
  hasMore: boolean;
}

const SESSION_COLUMNS = [
  'id', 'firebase_uid', 'customer_id', 'practice_id', 'category', 'client_session_key', 'status',
  'started_at', 'completed_at', 'elapsed_seconds', 'repetition_count', 'mala_count',
  'submitted_entries', 'reflection_entries', 'audio_progress_seconds', 'audio_completed', 'manually_completed',
  'scripture_reference', 'reading_progress',
].join(',');

const ACTIVITY_COLUMNS = [
  'id', 'firebase_uid', 'customer_id', 'practice_id', 'category', 'status', 'started_at', 'completed_at',
  'elapsed_seconds', 'repetition_count', 'mala_count', 'submitted_entries',
  'audio_progress_seconds', 'audio_completed', 'manually_completed',
  'scripture_reference', 'reading_progress',
].join(',');

const PRACTICE_CATEGORIES = new Set<PracticeCategory>(['meditation', 'japa', 'mantra', 'gratitude', 'scripture_reading']);
const CUSTOMER_HISTORY_CATEGORIES = new Set<CustomerHistoryCategory>(['japa', 'mantra', 'gratitude', 'scripture_reading']);
const SESSION_STATUSES = new Set<PracticeSessionStatus>(['in_progress', 'completed', 'abandoned']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPracticeSession(value: unknown): value is CustomerPracticeSession {
  return isRecord(value) &&
    typeof value.id === 'string' &&
    (value.firebase_uid === null || typeof value.firebase_uid === 'string') &&
    (value.customer_id === undefined || value.customer_id === null || typeof value.customer_id === 'string') &&
    typeof value.practice_id === 'string' &&
    typeof value.category === 'string' &&
    PRACTICE_CATEGORIES.has(value.category as PracticeCategory) &&
    typeof value.client_session_key === 'string' &&
    typeof value.status === 'string' &&
    SESSION_STATUSES.has(value.status as PracticeSessionStatus) &&
    typeof value.started_at === 'string' &&
    (value.completed_at === null || typeof value.completed_at === 'string') &&
    Number.isSafeInteger(value.elapsed_seconds) &&
    Number.isSafeInteger(value.repetition_count) &&
    Number.isSafeInteger(value.mala_count) &&
    Number.isSafeInteger(value.submitted_entries) &&
    Array.isArray(value.reflection_entries) &&
    value.reflection_entries.every(entry => typeof entry === 'string') &&
    Number.isSafeInteger(value.audio_progress_seconds) &&
    typeof value.audio_completed === 'boolean' &&
    typeof value.manually_completed === 'boolean' &&
    (value.scripture_reference === null || isRecord(value.scripture_reference)) &&
    (value.reading_progress === null || isReadingProgress(value.reading_progress));
}

function isReadingProgress(value: unknown): value is ReadingProgress {
  return isRecord(value) &&
    typeof value.scripture_id === 'string' &&
    typeof value.chapter_id === 'string' &&
    Number.isSafeInteger(value.verse_number) &&
    typeof value.language === 'string';
}

function parsePracticeSession(value: unknown): CustomerPracticeSession {
  if (!isPracticeSession(value)) throw new Error('Sadhana progress storage returned an invalid session.');
  return value;
}

function isCustomerPracticeActivity(value: unknown): value is CustomerPracticeActivity {
  return isRecord(value) &&
    typeof value.id === 'string' &&
    (value.firebase_uid === null || typeof value.firebase_uid === 'string') &&
    (value.customer_id === undefined || value.customer_id === null || typeof value.customer_id === 'string') &&
    typeof value.practice_id === 'string' &&
    typeof value.category === 'string' &&
    CUSTOMER_HISTORY_CATEGORIES.has(value.category as CustomerHistoryCategory) &&
    typeof value.status === 'string' &&
    SESSION_STATUSES.has(value.status as PracticeSessionStatus) &&
    typeof value.started_at === 'string' &&
    Number.isFinite(Date.parse(value.started_at)) &&
    (value.completed_at === null || typeof value.completed_at === 'string' && Number.isFinite(Date.parse(value.completed_at))) &&
    Number.isSafeInteger(value.elapsed_seconds) &&
    Number.isSafeInteger(value.repetition_count) &&
    Number.isSafeInteger(value.mala_count) &&
    Number.isSafeInteger(value.submitted_entries) &&
    Number.isSafeInteger(value.audio_progress_seconds) &&
    typeof value.audio_completed === 'boolean' &&
    typeof value.manually_completed === 'boolean' &&
    (value.scripture_reference === null || isRecord(value.scripture_reference)) &&
    (value.reading_progress === null || isReadingProgress(value.reading_progress));
}

function parseCustomerPracticeActivity(value: unknown): CustomerPracticeActivity {
  if (!isCustomerPracticeActivity(value)) throw new Error('Sadhana activity history returned an invalid session.');
  return value;
}

function practiceReadingReference(practice: SadhanaPractice): Record<string, unknown> | null {
  if (practice.category !== 'scripture_reading') return null;
  const config = practice.category_config;
  return {
    scripture_id: typeof config.scripture_id === 'string' ? config.scripture_id : null,
    scripture_name: typeof config.scripture_name === 'string' ? config.scripture_name : null,
    chapter_id: typeof config.chapter_id === 'string' ? config.chapter_id : null,
    chapter_number: typeof config.chapter_number === 'number' ? config.chapter_number : null,
    start_verse: typeof config.start_verse === 'number' ? config.start_verse : null,
    end_verse: typeof config.end_verse === 'number' ? config.end_verse : null,
  };
}

function assertNonMeditationPractice(practice: SadhanaPractice): void {
  if (practice.category === 'meditation') {
    throw new Error('Meditation progress uses the existing meditation session service.');
  }
}

function toProgress(session: CustomerPracticeSession): PracticeSessionProgress {
  return {
    elapsedSeconds: session.elapsed_seconds,
    repetitions: session.repetition_count,
    malaCount: session.mala_count,
    submittedEntries: session.submitted_entries,
    reflectionEntries: session.reflection_entries,
    audioProgressSeconds: session.audio_progress_seconds,
    audioCompleted: session.audio_completed,
    manuallyCompleted: session.manually_completed,
    readingProgress: session.reading_progress,
  };
}

import { getCustomerSupabase as getSessionClient } from '../../lib/customerSupabase';
import { resolveCanonicalCustomer, type CanonicalCustomerIdentity } from '../../lib/auth';

export function createPracticeSessionStore(
  getDb: () => SupabaseClient,
  getUser: () => Promise<CanonicalCustomerIdentity | null>,
) {
  const loadIdentity = getUser;
  const sameIdentity = (current: CanonicalCustomerIdentity, previous: CanonicalCustomerIdentity) =>
    current.customerId === previous.customerId &&
    current.legacyFirebaseUid === previous.legacyFirebaseUid;
  const rowMatchesIdentity = (row: CustomerPracticeSession | CustomerPracticeActivity, user: CanonicalCustomerIdentity) =>
    row.customer_id === user.customerId;
  const findLatest = async (practice: SadhanaPractice, user: CanonicalCustomerIdentity) => {
    const base = getDb().from('customer_sadhana_practice_sessions')
      .select(SESSION_COLUMNS)
      .eq('practice_id', practice.id)
      .eq('category', practice.category);
    const { data, error } = await base.eq('customer_id', user.customerId)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`Sadhana progress could not be loaded (${error.code ?? 'database error'}).`);
    return data === null ? null : parsePracticeSession(data);
  };
  const findBySessionKey = async (
    practice: SadhanaPractice,
    user: CanonicalCustomerIdentity,
    clientSessionKey: string,
  ) => {
    const base = getDb().from('customer_sadhana_practice_sessions')
      .select(SESSION_COLUMNS)
      .eq('practice_id', practice.id)
      .eq('category', practice.category)
      .eq('client_session_key', clientSessionKey);
    const { data, error } = await base.eq('customer_id', user.customerId).maybeSingle();
    if (error) throw new Error(`Sadhana progress could not be loaded (${error.code ?? 'database error'}).`);
    return data === null ? null : parsePracticeSession(data);
  };

  return {
    async loadHistory(practice: SadhanaPractice, page = 0): Promise<PracticeSessionHistoryPage> {
      assertNonMeditationPractice(practice);
      const user = await loadIdentity();
      if (!user) throw new Error('Sign in to load Sadhana practice history.');
      if (!Number.isSafeInteger(page) || page < 0) throw new Error('Invalid Sadhana history page.');
      const pageSize = 20;
      const base = getDb().from('customer_sadhana_practice_sessions')
        .select(SESSION_COLUMNS)
        .eq('practice_id', practice.id)
        .eq('category', practice.category);
      const { data, error } = await base.eq('customer_id', user.customerId)
        .order('started_at', { ascending: false })
        .range(page * pageSize, page * pageSize + pageSize);
      if (error) throw new Error(`Sadhana practice history could not be loaded (${error.code ?? 'database error'}).`);
      const rechecked = await loadIdentity();
      if (!rechecked || !sameIdentity(rechecked, user)) throw new Error('Your account changed while loading Sadhana history.');
      const rows = Array.isArray(data) ? data.map(parsePracticeSession) : [];
      return { sessions: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
    },

    async loadCategoryHistory(category: CustomerHistoryCategory, page = 0): Promise<CustomerPracticeActivityPage> {
      if (!CUSTOMER_HISTORY_CATEGORIES.has(category)) throw new Error('Invalid Sadhana history category.');
      const user = await loadIdentity();
      if (!user) throw new Error('Sign in to load Sadhana activity history.');
      if (!Number.isSafeInteger(page) || page < 0) throw new Error('Invalid Sadhana history page.');
      const pageSize = 100;
      const base = getDb().from('customer_sadhana_practice_sessions')
        .select(ACTIVITY_COLUMNS)
        .eq('category', category);
      const { data, error } = await base.eq('customer_id', user.customerId)
        .order('started_at', { ascending: false })
        .range(page * pageSize, page * pageSize + pageSize);
      if (error) throw new Error(`Saved ${category} activity could not be loaded (${error.code ?? 'database error'}).`);
      const rechecked = await loadIdentity();
      if (!rechecked || !sameIdentity(rechecked, user)) throw new Error('Your account changed while loading Sadhana history.');
      const rows = Array.isArray(data) ? data.map(parseCustomerPracticeActivity) : [];
      if (rows.some(row => !rowMatchesIdentity(row, user) || row.category !== category)) {
        throw new Error('Sadhana activity history did not match the signed-in account.');
      }
      return { sessions: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
    },

    async loadOrStart(practice: SadhanaPractice, clientSessionKey?: string): Promise<CustomerPracticeSession> {
      assertNonMeditationPractice(practice);
      const user = await loadIdentity();
      if (!user) throw new Error('Sign in to save Sadhana practice progress.');
      const existing = await findLatest(practice, user);
      const rechecked = await loadIdentity();
      if (!rechecked || !sameIdentity(rechecked, user)) throw new Error('Your account changed while loading Sadhana progress.');
      if (existing) return existing;

      const { data, error } = await getDb().from('customer_sadhana_practice_sessions')
        .insert({
          firebase_uid: null,
          customer_id: user.customerId,
          practice_id: practice.id,
          category: practice.category,
          client_session_key: clientSessionKey ?? crypto.randomUUID(),
          status: 'in_progress',
          scripture_reference: practiceReadingReference(practice),
        })
        .select(SESSION_COLUMNS)
        .single();
      if (error) {
        if (error.code === '23505') {
          const concurrent = await findLatest(practice, user);
          if (concurrent) return concurrent;
        }
        throw new Error(`Sadhana session could not be started (${error.code ?? 'database error'}).`);
      }
      const accountRecheck = await loadIdentity();
      if (!accountRecheck || !sameIdentity(accountRecheck, user)) throw new Error('Your account changed while starting Sadhana progress.');
      return parsePracticeSession(data);
    },

    async startNew(practice: SadhanaPractice, clientSessionKey?: string): Promise<CustomerPracticeSession> {
      assertNonMeditationPractice(practice);
      const user = await loadIdentity();
      if (!user) throw new Error('Sign in to save Sadhana practice progress.');
      const { data, error } = await getDb().from('customer_sadhana_practice_sessions')
        .insert({
          firebase_uid: null,
          customer_id: user.customerId,
          practice_id: practice.id,
          category: practice.category,
          client_session_key: clientSessionKey ?? crypto.randomUUID(),
          status: 'in_progress',
          scripture_reference: practiceReadingReference(practice),
        })
        .select(SESSION_COLUMNS)
        .single();
      if (error) {
        if (error.code === '23505') {
          if (clientSessionKey) {
            const existing = await findBySessionKey(practice, user, clientSessionKey);
            if (existing) return existing;
          }
          const concurrent = await findLatest(practice, user);
          if (concurrent?.status === 'in_progress') return concurrent;
        }
        throw new Error(`A new Sadhana session could not be started (${error.code ?? 'database error'}).`);
      }
      const rechecked = await loadIdentity();
      if (!rechecked || !sameIdentity(rechecked, user)) throw new Error('Your account changed while starting Sadhana progress.');
      return parsePracticeSession(data);
    },

    async save(
      practice: SadhanaPractice,
      session: CustomerPracticeSession,
      progress: PracticeSessionProgress,
      status: PracticeSessionStatus,
    ): Promise<CustomerPracticeSession> {
      assertNonMeditationPractice(practice);
      const user = await loadIdentity();
      if (!user) throw new Error('Sign in to save Sadhana practice progress.');
      const ownsSession = session.customer_id === user.customerId;
      if (!ownsSession || session.practice_id !== practice.id || session.category !== practice.category) {
        throw new Error('Sadhana session ownership or practice does not match the current account.');
      }
      if (!Number.isSafeInteger(progress.elapsedSeconds) || progress.elapsedSeconds < 0 ||
          !Number.isSafeInteger(progress.repetitions) || progress.repetitions < 0 ||
          !Number.isSafeInteger(progress.malaCount) || progress.malaCount < 0 ||
          !Number.isSafeInteger(progress.submittedEntries) || progress.submittedEntries < 0 ||
          progress.reflectionEntries.some(entry => typeof entry !== 'string' || entry.length > 2000)) {
        throw new Error('Sadhana progress contains invalid values.');
      }
      const { data, error } = await getDb().from('customer_sadhana_practice_sessions')
        .update({
          status,
          completed_at: status === 'completed' ? new Date().toISOString() : null,
          elapsed_seconds: progress.elapsedSeconds,
          repetition_count: progress.repetitions,
          mala_count: progress.malaCount,
          submitted_entries: progress.submittedEntries,
          reflection_entries: progress.reflectionEntries,
          audio_progress_seconds: progress.audioProgressSeconds,
          audio_completed: progress.audioCompleted,
          manually_completed: progress.manuallyCompleted,
          reading_progress: progress.readingProgress,
        })
        .eq('id', session.id)
        .eq('customer_id', user.customerId)
        .eq('practice_id', practice.id)
        .eq('category', practice.category)
        .select(SESSION_COLUMNS)
        .maybeSingle();
      if (error) throw new Error(`Sadhana progress could not be saved (${error.code ?? 'database error'}).`);
      if (!data) throw new Error('Sadhana progress was not saved for this account.');
      const rechecked = await loadIdentity();
      if (!rechecked || !sameIdentity(rechecked, user)) throw new Error('Your account changed while saving Sadhana progress.');
      return parsePracticeSession(data);
    },
  };
}

export const practiceSessionStore = createPracticeSessionStore(getSessionClient, async () => {
  return resolveCanonicalCustomer();
});

export function restorePracticeProgress(session: CustomerPracticeSession): PracticeSessionProgress {
  return toProgress(session);
}
