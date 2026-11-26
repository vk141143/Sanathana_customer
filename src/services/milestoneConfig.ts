/**
 * Milestone Configuration — single source of truth for all streak milestones.
 * Add new milestones here without touching the streak engine or UI components.
 *
 * reward_type is reserved for future use:
 *   'achievement_only'  — badge/title only (current default)
 *   'content_unlock'    — unlocks specific content
 *   'premium_access'    — unlocks a premium feature
 *   'rewarded_ad_unlock'— future: requires watching a rewarded ad (NOT implemented)
 *
 * IMPORTANT: rewarded_ad_unlock milestones must NEVER be auto-granted.
 * Ad verification and reward claiming are separate flows, not yet implemented.
 */

import type { StreakCategory } from './streakEngine';

export type RewardType =
  | 'achievement_only'
  | 'content_unlock'
  | 'premium_access'
  | 'rewarded_ad_unlock'; // reserved — do not implement ad flow yet

export interface MilestoneDefinition {
  /** Unique stable code — used as DB milestone_code. Never change after deploy. */
  code: string;
  category: StreakCategory;
  requiredStreak: number;
  title: string;
  description: string;
  /** Icon key for UI rendering. */
  icon: string;
  rewardType: RewardType;
  /** Set false to disable without deleting. */
  active: boolean;
}

const sadhana = (
  code: string, days: number, title: string, description: string, icon: string,
): MilestoneDefinition => ({
  code, category: 'sadhana', requiredStreak: days,
  title, description, icon, rewardType: 'achievement_only', active: true,
});

const cat = (
  category: StreakCategory, code: string, days: number,
  title: string, description: string, icon: string,
): MilestoneDefinition => ({
  code, category, requiredStreak: days,
  title, description, icon, rewardType: 'achievement_only', active: true,
});

export const MILESTONE_DEFINITIONS: MilestoneDefinition[] = [
  // ── Overall Sadhana ──────────────────────────────────────────────────────
  sadhana('sadhana_3',   3,   'Sacred Start',       'Maintain a 3-day Sadhana streak',   'flame'),
  sadhana('sadhana_7',   7,   'Steady Flame',        'Maintain a 7-day Sadhana streak',   'flame'),
  sadhana('sadhana_14',  14,  'Discipline Keeper',   'Maintain a 14-day Sadhana streak',  'flame'),
  sadhana('sadhana_21',  21,  'Sadhana Warrior',     'Maintain a 21-day Sadhana streak',  'flame'),
  sadhana('sadhana_30',  30,  'Temple Guardian',     'Maintain a 30-day Sadhana streak',  'flame'),
  sadhana('sadhana_50',  50,  'Unwavering Soul',     'Maintain a 50-day Sadhana streak',  'flame'),
  sadhana('sadhana_75',  75,  'Sacred Pilgrim',      'Maintain a 75-day Sadhana streak',  'flame'),
  sadhana('sadhana_100', 100, 'Divine Seeker',       'Maintain a 100-day Sadhana streak', 'flame'),
  sadhana('sadhana_108', 108, 'Eternal Devotee',     'Complete the sacred 108-day journey','flame'),

  // ── Meditation ───────────────────────────────────────────────────────────
  cat('meditation', 'med_3',   3,   'Mindful Beginner',   '3 consecutive meditation days',   'flower'),
  cat('meditation', 'med_7',   7,   'Inner Stillness',    '7 consecutive meditation days',   'flower'),
  cat('meditation', 'med_21',  21,  'Dhyana Sadhaka',     '21 consecutive meditation days',  'flower'),
  cat('meditation', 'med_108', 108, 'Eternal Meditator',  '108 consecutive meditation days', 'flower'),

  // ── Japa ─────────────────────────────────────────────────────────────────
  cat('japa', 'japa_3',   3,   'Mantra Seeker',    '3 consecutive Japa days',   'sparkles'),
  cat('japa', 'japa_7',   7,   'Japa Sadhaka',     '7 consecutive Japa days',   'sparkles'),
  cat('japa', 'japa_21',  21,  'Devoted Chanter',  '21 consecutive Japa days',  'sparkles'),
  cat('japa', 'japa_108', 108, 'Eternal Japa',     '108 consecutive Japa days', 'sparkles'),

  // ── Mantra ───────────────────────────────────────────────────────────────
  cat('mantra', 'mantra_3',  3,  'Mantra Listener',  '3 consecutive Mantra days',  'music'),
  cat('mantra', 'mantra_7',  7,  'Sacred Sound',     '7 consecutive Mantra days',  'music'),
  cat('mantra', 'mantra_30', 30, 'Nada Yogi',        '30 consecutive Mantra days', 'music'),

  // ── Gratitude ────────────────────────────────────────────────────────────
  cat('gratitude', 'grat_3',  3,  'Grateful Heart',   '3 consecutive Gratitude days',  'heart'),
  cat('gratitude', 'grat_7',  7,  'Thankful Soul',    '7 consecutive Gratitude days',  'heart'),
  cat('gratitude', 'grat_30', 30, 'Bhakti Practitioner','30 consecutive Gratitude days','heart'),

  // ── Scripture Reading ────────────────────────────────────────────────────
  cat('scripture_reading', 'scripture_3',  3,  'Scripture Seeker',  '3 consecutive reading days',  'book'),
  cat('scripture_reading', 'scripture_7',  7,  'Gyana Sadhaka',     '7 consecutive reading days',  'book'),
  cat('scripture_reading', 'scripture_30', 30, 'Scripture Scholar',  '30 consecutive reading days', 'book'),

  // ── Chant ────────────────────────────────────────────────────────────────
  cat('chant', 'chant_3',  3,  'Devotional Singer', '3 consecutive Chant days',  'music'),
  cat('chant', 'chant_7',  7,  'Kirtan Sadhaka',    '7 consecutive Chant days',  'music'),
  cat('chant', 'chant_30', 30, 'Eternal Kirtan',    '30 consecutive Chant days', 'music'),
];

/** Get all active milestones for a specific category. */
export function milestonesForCategory(category: StreakCategory): MilestoneDefinition[] {
  return MILESTONE_DEFINITIONS.filter(m => m.category === category && m.active);
}

/** Get the next locked milestone for a given category and current streak. */
export function nextLockedMilestone(
  category: StreakCategory,
  currentStreak: number,
): MilestoneDefinition | null {
  return milestonesForCategory(category)
    .filter(m => m.requiredStreak > currentStreak)
    .sort((a, b) => a.requiredStreak - b.requiredStreak)[0] ?? null;
}

/** Get all milestones unlocked by a given streak value. */
export function unlockedMilestones(
  category: StreakCategory,
  streak: number,
): MilestoneDefinition[] {
  return milestonesForCategory(category).filter(m => m.requiredStreak <= streak);
}
