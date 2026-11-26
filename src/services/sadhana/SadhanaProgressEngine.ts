// ============================================================
// SADHANA PROGRESS ENGINE
// Read-only helpers and pure calculation functions.
// XP balance writes are performed exclusively by the server-side
// finalize_customer_sadhana_xp function via confirmCustomerXp.
// This module never writes current_xp or total_xp directly.
// ============================================================

import { getCustomerSupabase as getClient } from '../../lib/customerSupabase';

import {
  PRACTICE_WEIGHTS,
  BASE_XP,
  MIN_XP,
  XP_MULTIPLIERS,
  DEFAULT_XP_MULTIPLIER,
  LEVELS,
  STREAK_MILESTONES,
  DAILY_COMPLETION_THRESHOLD,
  MANTRA_MIN_LISTEN_RATIO,
  GRACE_PERIOD_HOURS,
} from './progressConfig';
import type {
  SadhanaProgress,
  PracticeCompletionInput,
  DailyProgress,
  LevelInfo,
  MilestoneAchievement,
  PracticeResult,
} from './progressTypes';

// ── Date helpers ─────────────────────────────────────────────

function getLogicalDateISO(): string {
  const now = new Date();
  const hourLocal = now.getHours();
  if (hourLocal < GRACE_PERIOD_HOURS) {
    const yesterday = new Date(now.getTime() - 86400000);
    return yesterday.toISOString().split('T')[0];
  }
  return now.toISOString().split('T')[0];
}

function yesterdayISO(fromDate: string): string {
  const d = new Date(fromDate + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().split('T')[0];
}

// ── XP multiplier lookup ─────────────────────────────────────
function getXPMultiplier(levelNumber: number): number {
  return XP_MULTIPLIERS[levelNumber] ?? DEFAULT_XP_MULTIPLIER;
}

// ── calculateXP ──────────────────────────────────────────────
export function calculateXP(
  practice: PracticeCompletionInput['practice'],
  levelNumber: number,
): number {
  const base       = BASE_XP[practice];
  const multiplier = getXPMultiplier(levelNumber);
  return Math.max(MIN_XP, Math.round(base * multiplier));
}

// ── calculateLevel ───────────────────────────────────────────
export function calculateLevel(totalXP: number): number {
  let level = 1;
  for (const def of LEVELS) {
    if (totalXP >= def.xpRequired) level = def.level;
    else break;
  }
  return level;
}

// ── getCurrentLevel ──────────────────────────────────────────
export function getCurrentLevel(totalXP: number): LevelInfo {
  const levelNumber = calculateLevel(totalXP);
  const currentDef  = LEVELS.find(l => l.level === levelNumber)!;
  const nextDef     = LEVELS.find(l => l.level === levelNumber + 1);

  const xpForThisLevel = currentDef.xpRequired;
  const xpForNextLevel = nextDef?.xpRequired ?? 0;
  const xpRemaining    = nextDef ? Math.max(0, xpForNextLevel - totalXP) : 0;

  const rangeSize       = nextDef ? xpForNextLevel - xpForThisLevel : 1;
  const earned          = totalXP - xpForThisLevel;
  const progressPercent = nextDef
    ? Math.min(100, Math.round((earned / rangeSize) * 100))
    : 100;

  return {
    levelNumber,
    levelName:      currentDef.name,
    currentXP:      totalXP,
    xpForThisLevel,
    xpForNextLevel,
    xpRemaining,
    progressPercent,
  };
}

// ── getNextLevel ─────────────────────────────────────────────
export function getNextLevel(totalXP: number): LevelInfo | null {
  const currentNumber = calculateLevel(totalXP);
  const nextDef       = LEVELS.find(l => l.level === currentNumber + 1);
  if (!nextDef) return null;
  return getCurrentLevel(nextDef.xpRequired);
}

// ── getRemainingXP ───────────────────────────────────────────
export function getRemainingXP(totalXP: number): number {
  return getCurrentLevel(totalXP).xpRemaining;
}

// ── calculateDailyProgress ───────────────────────────────────
export function calculateDailyProgress(progress: SadhanaProgress): DailyProgress {
  const meditationWeight = progress.today_meditation_done ? PRACTICE_WEIGHTS.meditation : 0;
  const japaWeight       = progress.today_japa_done       ? PRACTICE_WEIGHTS.japa       : 0;
  const mantraWeight     = progress.today_mantra_done     ? PRACTICE_WEIGHTS.mantra     : 0;
  const gratitudeWeight  = progress.today_gratitude_done  ? PRACTICE_WEIGHTS.gratitude  : 0;

  const total        = meditationWeight + japaWeight + mantraWeight + gratitudeWeight;
  const totalPercent = Math.round(total * 100);

  return {
    meditationWeight,
    japaWeight,
    mantraWeight,
    gratitudeWeight,
    totalPercent,
    isComplete: total >= DAILY_COMPLETION_THRESHOLD,
    isPerfectDay: meditationWeight > 0 && japaWeight > 0 && mantraWeight > 0 && gratitudeWeight > 0,
  };
}

// ── updateStreak ─────────────────────────────────────────────
export function updateStreak(
  currentStreak:     number,
  longestStreak:     number,
  lastCompletedDate: string | null,
): { currentStreak: number; longestStreak: number; lastCompletedDate: string } {
  const logicalToday     = getLogicalDateISO();
  const logicalYesterday = yesterdayISO(logicalToday);

  let newStreak: number;
  if (lastCompletedDate === logicalToday) {
    newStreak = currentStreak;
  } else if (lastCompletedDate === logicalYesterday) {
    newStreak = currentStreak + 1;
  } else {
    newStreak = 1;
  }

  return {
    currentStreak:     newStreak,
    longestStreak:     Math.max(longestStreak, newStreak),
    lastCompletedDate: logicalToday,
  };
}

// ── resetStreak ──────────────────────────────────────────────
export function resetStreak(): { currentStreak: number; lastCompletedDate: null } {
  return { currentStreak: 0, lastCompletedDate: null };
}

// ── updateMilestones ─────────────────────────────────────────
export function updateMilestones(
  currentStreak:   number,
  alreadyAchieved: number[],
): MilestoneAchievement[] {
  return STREAK_MILESTONES
    .filter(days => currentStreak >= days)
    .map(days => ({
      days,
      isNew: !alreadyAchieved.includes(days),
    }));
}

// ── loadProgress ─────────────────────────────────────────────
// Read-only. Queries by user_id (UUID) for custom-auth users.
// Falls back to firebase_uid for legacy rows during migration.
export async function loadProgress(userId: string, throwOnError = false): Promise<SadhanaProgress | null> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId);
  const client = getClient();

  // Try user_id (UUID) first for custom-auth users
  if (isUuid) {
    const { data, error } = await client.from('sadhana_progress').select('*').eq('user_id', userId).maybeSingle();
    if (error) {
      console.error('[SadhanaEngine] loadProgress error:', { code: error.code, message: error.message });
      if (throwOnError) throw new Error('Progress details are temporarily unavailable.');
      return null;
    }
    if (data) return data as SadhanaProgress | null;
  }

  // Fallback: legacy firebase_uid lookup (existing users during migration)
  const { data, error } = await client.from('sadhana_progress').select('*').eq('firebase_uid', userId).maybeSingle();
  if (error) {
    console.error('[SadhanaEngine] loadProgress error:', { code: error.code, message: error.message });
    if (throwOnError) throw new Error('Progress details are temporarily unavailable.');
    return null;
  }
  return data as SadhanaProgress | null;
}

// ── recordPractice ───────────────────────────────────────────
// REMOVED. XP balance writes must go through the server-side
// finalize_customer_sadhana_xp function via confirmCustomerXp.
//
// Meditation and Japa: use confirmCustomerXp (customerXp.ts).
// Mantra and Gratitude: pending server-side verifier — no XP
// is awarded until a trusted server path exists.
//
// This stub is kept so callers that have not yet been updated
// compile without error. It performs no database writes and
// returns null immediately.
export async function recordPractice(
  _input: PracticeCompletionInput,
): Promise<PracticeResult | null> {
  // Intentionally empty. Do not add XP writes here.
  // See confirmCustomerXp in src/services/customerXp.ts.
  return null;
}
