/**
 * Streak Engine — pure calculation utilities.
 * No React, no database, no side effects.
 * All functions are deterministic given the same inputs.
 */

export type StreakCategory =
  | 'meditation'
  | 'japa'
  | 'mantra'
  | 'gratitude'
  | 'scripture_reading'
  | 'chant'
  | 'sadhana';

export interface StreakResult {
  category: StreakCategory;
  current: number;
  longest: number;
  totalActiveDays: number;
  lastActivityDate: string | null; // YYYY-MM-DD
  nextMilestone: number | null;
  milestoneProgress: number; // 0–100
}

/** Shift a YYYY-MM-DD date by `days` (positive = forward, negative = back). */
export function shiftDay(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Today's date in the user's local timezone as YYYY-MM-DD. */
export function localToday(tz?: string): string {
  const timezone = tz || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: timezone,
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const get = (type: string) => parts.find(p => p.type === type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

const MILESTONE_DAYS = [3, 7, 14, 21, 30, 50, 75, 100, 108] as const;

export function nextMilestone(current: number): number | null {
  return MILESTONE_DAYS.find(m => m > current) ?? null;
}

export function milestoneProgress(current: number): number {
  const next = nextMilestone(current);
  if (!next) return 100;
  const prev = [...MILESTONE_DAYS].reverse().find(m => m <= current) ?? 0;
  const range = next - prev;
  return Math.min(100, Math.round(((current - prev) / range) * 100));
}

/**
 * Calculate streak stats from an array of activity date strings (YYYY-MM-DD).
 * - Deduplicates dates.
 * - Ignores future dates.
 * - Preserves streak if last activity was yesterday (today not yet done).
 */
export function calculateStreak(
  rawDates: string[],
  category: StreakCategory,
  today: string,
): StreakResult {
  // Deduplicate and filter out future dates
  const dates = [...new Set(rawDates.filter(d => d <= today))].sort();
  const dateSet = new Set(dates);
  const totalActiveDays = dates.length;
  const lastActivityDate = dates.at(-1) ?? null;

  if (dates.length === 0) {
    return {
      category, current: 0, longest: 0, totalActiveDays: 0,
      lastActivityDate: null,
      nextMilestone: nextMilestone(0),
      milestoneProgress: milestoneProgress(0),
    };
  }

  // Current streak: walk back from today (or yesterday if today not done)
  let cursor = dateSet.has(today) ? today : shiftDay(today, -1);
  let current = 0;
  while (dateSet.has(cursor)) {
    current++;
    cursor = shiftDay(cursor, -1);
  }

  // Longest streak: scan all dates
  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of dates) {
    if (prev && d === shiftDay(prev, 1)) {
      run++;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
    prev = d;
  }
  // current streak may exceed longest if it spans today
  if (current > longest) longest = current;

  return {
    category,
    current,
    longest,
    totalActiveDays,
    lastActivityDate,
    nextMilestone: nextMilestone(current),
    milestoneProgress: milestoneProgress(current),
  };
}

/** Calculate all category streaks from pre-collected date arrays. */
export function calculateAllStreaks(
  dateSets: Record<StreakCategory, string[]>,
  today: string,
): Record<StreakCategory, StreakResult> {
  return Object.fromEntries(
    (Object.keys(dateSets) as StreakCategory[]).map(cat => [
      cat,
      calculateStreak(dateSets[cat], cat, today),
    ]),
  ) as Record<StreakCategory, StreakResult>;
}
