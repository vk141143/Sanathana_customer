import { BASE_XP, LEVELS, MIN_XP, XP_MULTIPLIERS } from '../../src/services/sadhana/progressConfig';
import type { RewardConfiguration } from './contract';

/** Review fixture only. Never activated or persisted by importing this module. */
export const proposedConfiguration: RewardConfiguration = {
  version: 'proposal-2026-11-09', approved: false,
  baseXp: { ...BASE_XP, scripture_reading: null }, multipliers: { ...XP_MULTIPLIERS }, minimumXp: MIN_XP,
  dailyAwardLimit: 1, meditationMinimumRatio: null, mantraMinimumRatio: 0.80,
  readingRewardUnit: null, averageWindowDays: 30,
  levels: LEVELS.map((level, i) => ({ level: level.level, name: level.name, requiredXp: level.xpRequired,
    consistencyDays: [1, 3, 7, 14, 21, 30, 45, 60, 90, 180][i],
    averagePercent: [30, 40, 50, 55, 60, 65, 70, 75, 80, 85][i] })),
  eternal: [
    [210, 'eternal-flame', 'Eternal Flame'], [270, 'divine-presence', 'Divine Presence'],
    [365, 'sanatana-guardian', 'Sanatana Guardian'], [500, 'eternal-devotee', 'Eternal Devotee'],
    [730, 'param-bhakta', 'Param Bhakta'], [1000, 'sanatana-legend', 'Sanatana Legend'],
  ].map(([days, code, name]) => ({ days: Number(days), code: String(code), name: String(name), averagePercent: null })),
};
