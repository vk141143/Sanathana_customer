import { randomUUID } from 'node:crypto';
import { categories, type AchievementUnlock, type Category, type DailyProgress, type ProgressSnapshot } from '../../src/services/sadhana/integration/contracts';
import { dateInTimezone, isCalendarDate, shiftCalendarDate } from '../../src/services/sadhana/integration/timezone';
import { PRACTICE_WEIGHTS, DAILY_COMPLETION_THRESHOLD } from '../../src/services/sadhana/progressConfig';
import { SadhanaError, type HistoricalState, type RewardConfiguration, type VerifiedCustomer } from './contract';

export function projectProgress(customer: VerifiedCustomer, history: HistoricalState, config: RewardConfiguration, now: string, timezone: string): ProgressSnapshot {
  if (!history.historyComplete || !isCalendarDate(history.historyStartDate)) throw new SadhanaError('HISTORY_UNVERIFIED', 'Historical progress must be reconciled before rewards are activated.', 503);
  const today = dateInTimezone(now, timezone);
  const days = new Map<string, DailyProgress>();
  const seen = new Set<string>();
  for (const activity of history.activities) {
    const source = JSON.stringify([activity.sourceKind, activity.sourceId]);
    if (activity.firebaseUid !== customer.uid || seen.has(source) || !isCalendarDate(activity.localDate) || !Number.isSafeInteger(activity.xp) || activity.xp < 0 || !Number.isFinite(activity.minutes) || activity.minutes < 0) throw new SadhanaError('HISTORY_INVALID', 'Accepted activity history is inconsistent.', 503);
    seen.add(source);
    let day = days.get(activity.localDate);
    if (!day) {
      day = { date: activity.localDate, timezone: activity.timezone, xp: 0, completionPercent: 0, complete: false, perfect: false, practiceCount: 0, practiceMinutes: 0,
        categories: Object.fromEntries(categories.map(category => [category, { complete: false, completionPercent: 0 }])) as DailyProgress['categories'] };
      days.set(activity.localDate, day);
    }
    day.xp += activity.xp; day.practiceCount++; day.practiceMinutes += activity.minutes;
    day.categories[activity.category] = { complete: true, completionPercent: 100 };
    day.completionPercent = Math.round(Object.entries(PRACTICE_WEIGHTS).reduce((sum, [category, weight]) => sum + (day!.categories[category as Category].complete ? weight * 100 : 0), 0));
    day.complete = day.completionPercent >= DAILY_COMPLETION_THRESHOLD * 100;
    day.perfect = day.completionPercent === 100;
  }
  // Explicit empty current day; no future days are generated.
  if (!days.has(today)) days.set(today, { date: today, timezone, xp: 0, completionPercent: 0, complete: false, perfect: false, practiceCount: 0, practiceMinutes: 0, categories: Object.fromEntries(categories.map(category => [category, { complete: false, completionPercent: 0 }])) as DailyProgress['categories'] });
  const streaks = (['sadhana', ...categories] as const).map(kind => {
    const eligible = [...days.values()].filter(day => day.date <= today && (kind === 'sadhana' ? day.complete : day.categories[kind].complete)).map(day => day.date).sort();
    const dates = new Set(eligible);
    let cursor = dates.has(today) ? today : shiftCalendarDate(today, -1), current = 0;
    while (dates.has(cursor)) { current++; cursor = shiftCalendarDate(cursor, -1); }
    let longest = history.longestStreaks[kind] ?? 0, run = 0, previous: string | null = null;
    for (const date of eligible) { run = previous && shiftCalendarDate(previous, 1) === date ? run + 1 : 1; longest = Math.max(longest, run); previous = date; }
    return { kind, current, longest, lastCompletedDate: eligible.at(-1) ?? null };
  });
  const end = days.get(today)!.complete ? today : shiftCalendarDate(today, -1);
  let sum = 0, count = 0;
  for (let i = 0; i < config.averageWindowDays; i++) {
    const date = shiftCalendarDate(end, -i);
    if (date < history.historyStartDate) break;
    sum += days.get(date)?.completionPercent ?? 0; count++;
  }
  const average = count ? sum / count : 0;
  const consistency = streaks.find(streak => streak.kind === 'sadhana')!.current;
  const lifetimeXp = history.openingXp + history.activities.reduce((sum, activity) => sum + activity.xp, 0);
  if (!Number.isSafeInteger(lifetimeXp) || lifetimeXp < 0) throw new SadhanaError('HISTORY_INVALID', 'Invalid reconciled XP balance.', 503);
  const eligible = config.levels.filter(level => lifetimeXp >= level.requiredXp && consistency >= level.consistencyDays && average >= level.averagePercent);
  const currentLevel = Math.max(history.highestUnlockedLevel, 1, ...eligible.map(level => level.level));
  return { firebaseUid: customer.uid, revision: randomUUID(), asOf: now, timezone, lifetimeXp, consistencyDays: consistency,
    averageCompletionPercent: average, currentLevel,
    levels: config.levels.map(level => ({ level: level.level, name: level.name, requiredXp: level.requiredXp, requiredConsistencyDays: level.consistencyDays, requiredAveragePercent: level.averagePercent,
      unlocked: level.level <= currentLevel, eligible: eligible.some(value => value.level === level.level) })),
    streaks, achievements: structuredClone(history.achievements), daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)) };
}

export function newUnlocks(snapshot: ProgressSnapshot, config: RewardConfiguration): AchievementUnlock[] {
  const definitions = [
    ...snapshot.levels.filter(level => level.eligible).map(level => ({ code: `level-${level.level}`, name: level.name, description: `Reached ${level.name} through XP and consistent practice.` })),
    ...config.eternal.filter(m => snapshot.currentLevel === 10 && m.averagePercent !== null && snapshot.consistencyDays >= m.days && snapshot.averageCompletionPercent >= m.averagePercent)
      .map(m => ({ code: m.code, name: m.name, description: `${m.days} consistency days on the Eternal Journey.` })),
  ];
  return definitions.filter(definition => !snapshot.achievements.some(item => item.code === definition.code)).map(definition => ({
    id: randomUUID(), ...definition, artworkReference: `emblem:${definition.code}`, unlockedAt: snapshot.asOf,
    xpAtUnlock: snapshot.lifetimeXp, consistencyDaysAtUnlock: snapshot.consistencyDays, averagePercentAtUnlock: snapshot.averageCompletionPercent,
  }));
}
