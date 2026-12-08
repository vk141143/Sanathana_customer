import { fetchActiveSadhanaPractices, getPracticeTarget, type SadhanaPractice } from './practiceCatalog';
import {
  practiceSessionStore,
  restorePracticeProgress,
  type CustomerPracticeSession,
} from './practiceSessions';

export const GRATITUDE_QUESTIONS = [
  'What are three things you feel grateful for today?',
  'Who is someone you feel grateful for, and why?',
  'What is something about yourself that you appreciate?',
] as const;

export const GRATITUDE_ANSWER_LIMIT = 500;

export interface GratitudeRecord {
  date: string;
  session: CustomerPracticeSession;
  answers: [string, string, string];
}

export interface GratitudeExperienceData {
  practice: SadhanaPractice;
  sessions: CustomerPracticeSession[];
}

export interface GratitudeExperienceServices {
  load(): Promise<GratitudeExperienceData>;
  save(
    practice: SadhanaPractice,
    answers: [string, string, string],
    date: string,
  ): Promise<CustomerPracticeSession>;
}

export function localDateKey(date: Date): string {
  const year = date.getFullYear().toString().padStart(4, '0');
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function gratitudeSessionKey(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('A valid local date is required.');
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw new Error('A valid local date is required.');
  }
  return `00000000-0000-4000-8000-${date.replace(/-/g, '')}0000`;
}

export function gratitudeAnswers(session: CustomerPracticeSession): [string, string, string] {
  const saved = session.reflection_entries.slice(-GRATITUDE_QUESTIONS.length);
  return [
    saved[0] ?? '',
    saved[1] ?? '',
    saved[2] ?? '',
  ];
}

export function gratitudeRecordDate(session: CustomerPracticeSession): string | null {
  if (session.status !== 'completed' || !session.completed_at) return null;
  const completedAt = new Date(session.completed_at);
  return Number.isNaN(completedAt.getTime()) ? null : localDateKey(completedAt);
}

export function completedGratitudeRecords(sessions: CustomerPracticeSession[]): GratitudeRecord[] {
  const byDate = new Map<string, GratitudeRecord>();
  const sorted = [...sessions].sort((a, b) => {
    const dateA = a.completed_at ? Date.parse(a.completed_at) : 0;
    const dateB = b.completed_at ? Date.parse(b.completed_at) : 0;
    return dateB - dateA;
  });
  for (const session of sorted) {
    const date = gratitudeRecordDate(session);
    if (date && !byDate.has(date)) byDate.set(date, { date, session, answers: gratitudeAnswers(session) });
  }
  return [...byDate.values()];
}

function isValidAnswers(answers: [string, string, string]): boolean {
  return answers.length === GRATITUDE_QUESTIONS.length &&
    answers.every(answer => typeof answer === 'string' && answer.trim().length > 0 &&
      answer.trim().length <= GRATITUDE_ANSWER_LIMIT);
}

export const gratitudeExperienceServices: GratitudeExperienceServices = {
  async load() {
    const practices = await fetchActiveSadhanaPractices();
    const practice = practices.find(item => item.category === 'gratitude');
    if (!practice) throw new Error('The Gratitude practice is not available right now.');

    const sessions: CustomerPracticeSession[] = [];
    for (let page = 0; page < 1000; page += 1) {
      const result = await practiceSessionStore.loadHistory(practice, page);
      sessions.push(...result.sessions);
      if (!result.hasMore) return { practice, sessions };
    }
    throw new Error('Gratitude history could not be fully loaded. Please try again.');
  },

  async save(practice, answers, date) {
    if (practice.category !== 'gratitude') throw new Error('Only Gratitude practices can save reflections here.');
    if (!isValidAnswers(answers)) throw new Error('Please answer all three questions using 500 characters or fewer.');

    const clientSessionKey = gratitudeSessionKey(date);
    for (let page = 0; page < 1000; page += 1) {
      const history = await practiceSessionStore.loadHistory(practice, page);
      const completedToday = history.sessions.find(session => gratitudeRecordDate(session) === date);
      if (completedToday) return completedToday;
      if (!history.hasMore) break;
      if (page === 999) throw new Error('Gratitude history could not be checked for a same-day reflection. Please try again.');
    }

    let session = await practiceSessionStore.loadOrStart(practice, clientSessionKey);
    if (session.status === 'completed' && gratitudeRecordDate(session) === date) return session;
    if (session.status !== 'in_progress') {
      session = await practiceSessionStore.startNew(practice, clientSessionKey);
    }
    if (session.status === 'completed' && gratitudeRecordDate(session) === date) return session;
    if (session.status !== 'in_progress') throw new Error('The Gratitude session could not be opened for saving.');

    const progress = restorePracticeProgress(session);
    const submittedEntries = progress.submittedEntries + answers.length;
    const completionRule = practice.completion_rule ?? 'manual';
    if (completionRule === 'entries_submitted') {
      const target = getPracticeTarget(practice);
      if (!target || submittedEntries < target.value) {
        throw new Error('This Gratitude practice requires more submitted entries than the three-question reflection can provide. Please contact your administrator.');
      }
    } else if (completionRule !== 'manual') {
      throw new Error('This Gratitude practice uses a completion rule that the reflection flow cannot fulfill. Please contact your administrator.');
    }

    return practiceSessionStore.save(practice, session, {
      ...progress,
      submittedEntries,
      reflectionEntries: [...progress.reflectionEntries, ...answers.map(answer => answer.trim())].slice(-100),
      manuallyCompleted: true,
    }, 'completed');
  },
};
