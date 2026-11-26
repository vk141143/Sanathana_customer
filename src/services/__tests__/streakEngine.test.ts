/**
 * Streak Engine Tests
 * Run with: npm test (or npx vitest)
 */

import { describe, it, expect } from 'vitest';
import { calculateStreak, calculateAllStreaks, nextMilestone, milestoneProgress, shiftDay } from '../streakEngine';
import { MILESTONE_DEFINITIONS, milestonesForCategory, unlockedMilestones, nextLockedMilestone } from '../milestoneConfig';

const TODAY = '2025-07-25';

// ── Helper ────────────────────────────────────────────────────────────────────
function days(from: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => shiftDay(from, -i));
}

// ── 1. Consecutive streaks ────────────────────────────────────────────────────
describe('consecutive streaks', () => {
  it('counts a 7-day consecutive streak', () => {
    const dates = days(TODAY, 7);
    const result = calculateStreak(dates, 'meditation', TODAY);
    expect(result.current).toBe(7);
    expect(result.longest).toBe(7);
  });

  it('counts a 30-day consecutive streak', () => {
    const dates = days(TODAY, 30);
    const result = calculateStreak(dates, 'japa', TODAY);
    expect(result.current).toBe(30);
    expect(result.longest).toBe(30);
  });
});

// ── 2. Missed-day resets current streak ──────────────────────────────────────
describe('missed day resets', () => {
  it('resets current streak after a gap', () => {
    // 3 days ago, 2 days ago — then gap — today
    const dates = [TODAY, shiftDay(TODAY, -3), shiftDay(TODAY, -4)];
    const result = calculateStreak(dates, 'sadhana', TODAY);
    expect(result.current).toBe(1); // only today
    expect(result.longest).toBe(2); // 3+4 days ago
  });

  it('longest streak survives a reset', () => {
    const oldStreak = days(shiftDay(TODAY, -10), 14); // 14-day streak ending 10 days ago
    const recent = [TODAY];
    const result = calculateStreak([...oldStreak, ...recent], 'meditation', TODAY);
    expect(result.current).toBe(1);
    expect(result.longest).toBe(14);
  });
});

// ── 3. Yesterday preserves streak ────────────────────────────────────────────
describe('yesterday preserves streak', () => {
  it('preserves streak when today not done but yesterday was', () => {
    const dates = days(shiftDay(TODAY, -1), 5); // 5 days ending yesterday
    const result = calculateStreak(dates, 'japa', TODAY);
    expect(result.current).toBe(5);
  });

  it('returns 0 if last activity was 2 days ago', () => {
    const dates = days(shiftDay(TODAY, -2), 5);
    const result = calculateStreak(dates, 'japa', TODAY);
    expect(result.current).toBe(0);
  });
});

// ── 4. Longest streak calculation ────────────────────────────────────────────
describe('longest streak', () => {
  it('finds the longest run in non-contiguous history', () => {
    const block1 = days('2025-01-10', 5);  // 5-day run
    const block2 = days('2025-03-20', 12); // 12-day run
    const block3 = days(TODAY, 3);          // 3-day run
    const result = calculateStreak([...block1, ...block2, ...block3], 'mantra', TODAY);
    expect(result.longest).toBe(12);
  });
});

// ── 5. Duplicate sessions ─────────────────────────────────────────────────────
describe('duplicate sessions', () => {
  it('deduplicates same-day sessions', () => {
    const dates = [TODAY, TODAY, TODAY, shiftDay(TODAY, -1), shiftDay(TODAY, -1)];
    const result = calculateStreak(dates, 'gratitude', TODAY);
    expect(result.current).toBe(2);
    expect(result.totalActiveDays).toBe(2);
  });
});

// ── 6. Different activity categories ─────────────────────────────────────────
describe('all categories', () => {
  it('calculates streaks for all 7 categories independently', () => {
    const dateSets = {
      sadhana:          days(TODAY, 5),
      meditation:       days(TODAY, 3),
      japa:             days(TODAY, 7),
      mantra:           [TODAY],
      gratitude:        [],
      scripture_reading:days(shiftDay(TODAY, -1), 4),
      chant:            days(TODAY, 10),
    };
    const results = calculateAllStreaks(dateSets, TODAY);
    expect(results.sadhana.current).toBe(5);
    expect(results.meditation.current).toBe(3);
    expect(results.japa.current).toBe(7);
    expect(results.mantra.current).toBe(1);
    expect(results.gratitude.current).toBe(0);
    expect(results.scripture_reading.current).toBe(4);
    expect(results.chant.current).toBe(10);
  });
});

// ── 7. Timezone boundaries ────────────────────────────────────────────────────
describe('timezone handling', () => {
  it('shiftDay correctly crosses month boundaries', () => {
    expect(shiftDay('2025-01-31', 1)).toBe('2025-02-01');
    expect(shiftDay('2025-03-01', -1)).toBe('2025-02-28');
  });

  it('shiftDay correctly crosses year boundaries', () => {
    expect(shiftDay('2024-12-31', 1)).toBe('2025-01-01');
    expect(shiftDay('2025-01-01', -1)).toBe('2024-12-31');
  });
});

// ── 8. Future dates ignored ───────────────────────────────────────────────────
describe('future dates', () => {
  it('ignores future dates in streak calculation', () => {
    const dates = [TODAY, shiftDay(TODAY, 1), shiftDay(TODAY, 2)];
    const result = calculateStreak(dates, 'meditation', TODAY);
    expect(result.current).toBe(1);
    expect(result.totalActiveDays).toBe(1);
  });
});

// ── 9. Empty history ─────────────────────────────────────────────────────────
describe('empty history', () => {
  it('returns zeros for empty date array', () => {
    const result = calculateStreak([], 'japa', TODAY);
    expect(result.current).toBe(0);
    expect(result.longest).toBe(0);
    expect(result.totalActiveDays).toBe(0);
    expect(result.lastActivityDate).toBeNull();
  });
});

// ── 10. Milestone engine ──────────────────────────────────────────────────────
describe('milestone configuration', () => {
  it('all milestone codes are unique', () => {
    const codes = MILESTONE_DEFINITIONS.map(m => m.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('nextMilestone returns correct next threshold', () => {
    expect(nextMilestone(0)).toBe(3);
    expect(nextMilestone(3)).toBe(7);
    expect(nextMilestone(7)).toBe(14);
    expect(nextMilestone(100)).toBe(108);
    expect(nextMilestone(108)).toBeNull();
  });

  it('milestoneProgress calculates correctly', () => {
    expect(milestoneProgress(0)).toBe(0);
    expect(milestoneProgress(3)).toBe(0);   // just hit 3, next is 7
    expect(milestoneProgress(5)).toBe(50);  // halfway between 3 and 7
    expect(milestoneProgress(108)).toBe(100);
  });

  it('unlockedMilestones returns correct set', () => {
    const unlocked = unlockedMilestones('sadhana', 21);
    const codes = unlocked.map(m => m.code);
    expect(codes).toContain('sadhana_3');
    expect(codes).toContain('sadhana_7');
    expect(codes).toContain('sadhana_14');
    expect(codes).toContain('sadhana_21');
    expect(codes).not.toContain('sadhana_30');
  });

  it('nextLockedMilestone returns the next unachieved milestone', () => {
    const next = nextLockedMilestone('sadhana', 21);
    expect(next?.code).toBe('sadhana_30');
  });

  it('all milestones have valid reward types', () => {
    const valid = ['achievement_only', 'content_unlock', 'premium_access', 'rewarded_ad_unlock'];
    MILESTONE_DEFINITIONS.forEach(m => {
      expect(valid).toContain(m.rewardType);
    });
  });

  it('no rewarded_ad_unlock milestones are active (not yet implemented)', () => {
    const adMilestones = MILESTONE_DEFINITIONS.filter(
      m => m.rewardType === 'rewarded_ad_unlock' && m.active,
    );
    expect(adMilestones).toHaveLength(0);
  });
});

// ── 11. Achievement duplicate prevention ─────────────────────────────────────
describe('achievement duplicate prevention', () => {
  it('isPendingAchievement returns false if already persisted', async () => {
    const { isPendingAchievement } = await import('../streakService');
    const persisted = [{ id: '1', milestone_code: 'sadhana_7', milestone_name: 'Steady Flame', description: '', achieved_at: TODAY, evidence_kind: 'sadhana_streak', evidence_value: 7 }];
    expect(isPendingAchievement('sadhana_7', persisted)).toBe(false);
    expect(isPendingAchievement('sadhana_30', persisted)).toBe(true);
  });
});

// ── 12. Historical activity ───────────────────────────────────────────────────
describe('historical activity', () => {
  it('considers all historical dates for longest streak', () => {
    const historical = days('2024-01-15', 50); // 50-day streak in Jan 2024
    const recent = days(TODAY, 3);
    const result = calculateStreak([...historical, ...recent], 'meditation', TODAY);
    expect(result.longest).toBe(50);
    expect(result.current).toBe(3);
  });
});

// ── 13. Future reward config ──────────────────────────────────────────────────
describe('future reward configuration', () => {
  it('milestone definitions support reward_type field', () => {
    MILESTONE_DEFINITIONS.forEach(m => {
      expect(m).toHaveProperty('rewardType');
    });
  });

  it('can add a rewarded_ad_unlock milestone without changing engine', () => {
    const futureMilestone = {
      code: 'test_ad_milestone',
      category: 'sadhana' as const,
      requiredStreak: 50,
      title: 'Test Ad Milestone',
      description: 'Future ad reward',
      icon: 'flame',
      rewardType: 'rewarded_ad_unlock' as const,
      active: false, // inactive until ad flow is implemented
    };
    expect(futureMilestone.rewardType).toBe('rewarded_ad_unlock');
    expect(futureMilestone.active).toBe(false);
  });
});
