/**
 * useStreakEngine — single React hook for all streak data.
 * Used by AchievementsView, SpiritualGrowthPanel, and any future component.
 * Never duplicates streak calculation logic.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { supabase } from '../lib/supabase';
import { resolveCanonicalCustomer, type CanonicalCustomerIdentity } from '../lib/auth';
import { calculateAllStreaks, localToday, type StreakCategory, type StreakResult } from '../services/streakEngine';
import { fetchAllActivityDates, fetchUnlockedAchievements, type UnlockedAchievement } from '../services/streakService';
import { MILESTONE_DEFINITIONS, unlockedMilestones, type MilestoneDefinition } from '../services/milestoneConfig';

export type StreakLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface NewlyUnlockedMilestone {
  definition: MilestoneDefinition;
  /** true = just reached this session, not yet persisted */
  isNew: boolean;
}

export interface UseStreakEngineResult {
  status: StreakLoadStatus;
  error: string | null;
  streaks: Record<StreakCategory, StreakResult> | null;
  /** Achievements already persisted in DB */
  persistedAchievements: UnlockedAchievement[];
  /** Milestones newly reached this session (not yet in DB) */
  newlyUnlocked: NewlyUnlockedMilestone[];
  /** Dismiss a newly unlocked notification */
  dismissNew: (code: string) => void;
  refresh: () => void;
  today: string;
}

const ALL_CATEGORIES: StreakCategory[] = [
  'sadhana', 'meditation', 'japa', 'mantra', 'gratitude', 'scripture_reading', 'chant',
];


export function useStreakEngine(): UseStreakEngineResult {
  const [identity, setIdentity] = useState<CanonicalCustomerIdentity | null>(null);
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState<StreakLoadStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [streaks, setStreaks] = useState<Record<StreakCategory, StreakResult> | null>(null);
  const [persistedAchievements, setPersistedAchievements] = useState<UnlockedAchievement[]>([]);
  const [newlyUnlocked, setNewlyUnlocked] = useState<NewlyUnlockedMilestone[]>([]);
  const dismissedRef = useRef<Set<string>>(new Set());

  const refresh = useCallback(() => setRevision(v => v + 1), []);
  const today = localToday();

  // Auth: Firebase first, Supabase fallback
  useEffect(() => {
    let alive = true;
    const resolve = async () => {
      try {
        const resolved = await resolveCanonicalCustomer();
        if (alive) setIdentity(resolved);
      } catch {
        if (alive) setIdentity(null);
      }
    };
    void resolve();
    const unsubFirebase = onAuthStateChanged(auth, () => void resolve());
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => void resolve());
    return () => { alive = false; unsubFirebase(); subscription.unsubscribe(); };
  }, []);

  // Load streaks + achievements whenever uid or revision changes
  useEffect(() => {
    if (!identity) { setStatus('idle'); setStreaks(null); return; }
    let alive = true;
    setStatus('loading');
    setError(null);

    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

    Promise.allSettled([
      fetchAllActivityDates(identity, tz),
      fetchUnlockedAchievements(identity),
    ]).then(([datesResult, achievementsResult]) => {
      if (!alive) return;

      if (datesResult.status === 'rejected') {
        setError('Activity history could not be loaded.');
        setStreaks(null);
        setStatus('error');
        return;
      }
      if (achievementsResult.status === 'rejected') {
        setError('Saved achievements could not be loaded.');
        setStatus('error');
        return;
      }

      const dates = datesResult.value;
      const persisted = achievementsResult.value;

      const computed = calculateAllStreaks(dates, today);
      setStreaks(computed);
      setPersistedAchievements(persisted);

      // Detect newly unlocked milestones (reached but not yet in DB)
      const persistedCodes = new Set(persisted.map(a => a.milestone_code));
      const newly: NewlyUnlockedMilestone[] = [];
      for (const cat of ALL_CATEGORIES) {
        const streak = computed[cat].current;
        for (const def of unlockedMilestones(cat, streak)) {
          if (!persistedCodes.has(def.code) && !dismissedRef.current.has(def.code)) {
            newly.push({ definition: def, isNew: true });
          }
        }
      }
      setNewlyUnlocked(newly);
      setStatus('ready');
    });

    return () => { alive = false; };
  }, [identity, revision, today]);

  const dismissNew = useCallback((code: string) => {
    dismissedRef.current.add(code);
    setNewlyUnlocked(prev => prev.filter(n => n.definition.code !== code));
  }, []);

  return { status, error, streaks, persistedAchievements, newlyUnlocked, dismissNew, refresh, today };
}

/** Convenience: get all milestone definitions for a category with unlock status. */
export function useCategoryMilestones(
  category: StreakCategory,
  streak: number,
  persistedCodes: Set<string>,
) {
  return MILESTONE_DEFINITIONS
    .filter(m => m.category === category && m.active)
    .map(m => ({
      ...m,
      unlocked: m.requiredStreak <= streak || persistedCodes.has(m.code),
    }));
}
