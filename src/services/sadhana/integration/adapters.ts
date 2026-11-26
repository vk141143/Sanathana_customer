import type { ProgressSnapshot, SubmissionState } from './contracts';
import type { SadhanaProgress } from '../progressTypes';
import { parseCompletion, parseProgress } from './validators';

export function submissionPresentation(state: SubmissionState): { kind: string; message: string; earnedXp: number | null } {
  switch (state.status) {
    case 'saving': return { kind: 'saving', message: 'Saving activity…', earnedXp: null };
    case 'waiting': return { kind: 'pending', message: state.exhausted ? 'Confirmation unavailable. Check again later.' : 'Waiting for confirmation…', earnedXp: null };
    case 'account_changed': return { kind: 'unavailable', message: 'Sign in with the activity account to continue.', earnedXp: null };
    case 'unavailable': return { kind: 'unavailable', message: 'Activity confirmation is temporarily unavailable.', earnedXp: null };
    case 'result': {
      const response = parseCompletion(state.response);
      if (response.status === 'pending') return { kind: 'pending', message: 'Waiting for confirmation…', earnedXp: null };
      if (response.status === 'rejected') return { kind: 'rejected', message: response.message, earnedXp: null };
      const xp = response.award?.xpAwarded;
      return xp !== undefined && xp > 0
        ? { kind: 'reward', message: `Completion confirmed. ${xp} XP earned.`, earnedXp: xp }
        : { kind: 'completed', message: 'Completion confirmed.', earnedXp: null };
    }
  }
}

/** Pure view models for future screen adoption. Never derive level unlocks from XP.
 * Existing screens/hooks remain untouched and continue using their existing paths.
 */
export function progressPresentation(input: ProgressSnapshot | null, date: string) {
  if (input === null) return { status: 'unavailable' as const, legacyOverview: null, tracker: null, journey: null, milestones: null, levelCard: null };
  const snapshot = parseProgress(input);
  const today = snapshot.daily.find(day => day.date === date) ?? null;
  const streak = snapshot.streaks.find(item => item.kind === 'sadhana');
  const level = snapshot.levels.find(item => item.level === snapshot.currentLevel)!;
  const legacyOverview: Partial<SadhanaProgress> = {
    current_xp: snapshot.lifetimeXp, total_xp: snapshot.lifetimeXp,
    level_number: level.level, level_name: level.name,
    ...(streak ? { current_streak: streak.current, longest_streak: streak.longest, last_completed_date: streak.lastCompletedDate } : {}),
    ...(today ? { today_date: today.date, today_xp: today.xp, today_completion_percentage: today.completionPercent,
      completion_percentage: today.completionPercent, today_perfect_day: today.perfect,
      today_meditation_done: today.categories.meditation.complete, today_japa_done: today.categories.japa.complete,
      today_mantra_done: today.categories.mantra.complete, today_gratitude_done: today.categories.gratitude.complete } : {}),
  };
  return {
    status: 'available' as const, legacyOverview,
    tracker: { today, streaks: snapshot.streaks, recentAchievements: snapshot.achievements },
    journey: { days: snapshot.daily, lifetimeXp: snapshot.lifetimeXp },
    milestones: { levels: snapshot.levels, achievements: snapshot.achievements, consistencyDays: snapshot.consistencyDays, averagePercent: snapshot.averageCompletionPercent },
    levelCard: { current: level, lifetimeXp: snapshot.lifetimeXp, next: snapshot.levels.find(item => item.level === level.level + 1) ?? null },
  };
}
