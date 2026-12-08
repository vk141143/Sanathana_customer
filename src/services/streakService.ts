/**
 * Streak Service — database reads and achievement persistence.
 * Reads activity dates from all sources, persists unlocked achievements.
 * Never trusts client-computed streak values for award decisions.
 */

import { supabase } from '../lib/supabase';
import { getCustomerSupabase } from '../lib/customerSupabase';
import type { CanonicalCustomerIdentity } from '../lib/auth';
import type { StreakCategory } from './streakEngine';

export interface UnlockedAchievement {
  id: string;
  milestone_code: string;
  milestone_name: string;
  description: string;
  achieved_at: string;
  evidence_kind: string;
  evidence_value: number;
}

/** Fetch all activity dates for every streak category for a given user. */
export async function fetchAllActivityDates(
  identity: CanonicalCustomerIdentity,
  tz: string,
): Promise<Record<StreakCategory, string[]>> {
  const db = getCustomerSupabase();

  const toDate = (iso: string) => {
    try {
      const parts = new Intl.DateTimeFormat('en', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(new Date(iso));
      const get = (type: string) => parts.find(p => p.type === type)!.value;
      return `${get('year')}-${get('month')}-${get('day')}`;
    } catch {
      return iso.slice(0, 10);
    }
  };

  const ownerPracticeQuery = identity.legacyFirebaseUid
    ? getCustomerSupabase().from('customer_sadhana_practice_sessions').select('category, completed_at, started_at').eq('firebase_uid', identity.legacyFirebaseUid).eq('status', 'completed')
    : getCustomerSupabase().from('customer_sadhana_practice_sessions').select('category, completed_at, started_at').eq('customer_id', identity.customerId).eq('status', 'completed');

  const [meditationRes, practiceRes, chantRes] = await Promise.all([
    // Meditation sessions
    db.from('user_meditation_sessions')
      .select('started_at')
      .eq('firebase_uid', identity.legacyFirebaseUid ?? identity.customerId)
      .eq('status', 'completed'),

    // Japa / Mantra / Gratitude / Scripture Reading
    ownerPracticeQuery,

    // Chant sessions via chant_identities join
    db.from('chant_sessions')
      .select('started_at, chant_identities!inner(firebase_uid)')
      .eq('chant_identities.firebase_uid', identity.legacyFirebaseUid ?? identity.customerId)
      .eq('status', 'completed'),
  ]);
  if (meditationRes.error) throw new Error(`Meditation activity could not be loaded (${meditationRes.error.code}).`);
  if (practiceRes.error) throw new Error(`Sadhana activity could not be loaded (${practiceRes.error.code}).`);
  if (chantRes.error) throw new Error(`Chant activity could not be loaded (${chantRes.error.code}).`);
  const meditationDates: string[] = meditationRes.data ? meditationRes.data.map(r => toDate(r.started_at)) : [];

  const japaDates: string[] = [];
  const mantraDates: string[] = [];
  const gratitudeDates: string[] = [];
  const scriptureDates: string[] = [];

  if (practiceRes.data) {
    for (const row of practiceRes.data) {
      const date = toDate(row.completed_at ?? row.started_at);
      if (row.category === 'japa') japaDates.push(date);
      else if (row.category === 'mantra') mantraDates.push(date);
      else if (row.category === 'gratitude') gratitudeDates.push(date);
      else if (row.category === 'scripture_reading') scriptureDates.push(date);
    }
  }

  const chantDates: string[] = chantRes.data ? chantRes.data.map(r => toDate(r.started_at)) : [];

  // Overall Sadhana: a day counts if meditation + japa together reach 70%
  // (35+35) OR any two weighted practices reach ≥60%.
  // For streak purposes: day is active if meditation OR japa was done.
  const sadhanaSet = new Set([...meditationDates, ...japaDates, ...mantraDates, ...gratitudeDates]);
  const sadhanaDates = [...sadhanaSet];

  return {
    meditation: meditationDates,
    japa: japaDates,
    mantra: mantraDates,
    gratitude: gratitudeDates,
    scripture_reading: scriptureDates,
    chant: chantDates,
    sadhana: sadhanaDates,
  };
}

/** Read all unlocked achievements for a user from spiritual_milestone_awards. */
export async function fetchUnlockedAchievements(
  identity: CanonicalCustomerIdentity,
): Promise<UnlockedAchievement[]> {
  let query = supabase
    .from('spiritual_milestone_awards')
    .select('id, milestone_code, milestone_name, description, achieved_at, evidence_kind, evidence_value');
  query = identity.legacyFirebaseUid
    ? query.eq('firebase_uid', identity.legacyFirebaseUid)
    : query.eq('customer_id', identity.customerId);
  const { data, error } = await query
    .order('achieved_at', { ascending: false });

  if (error) throw new Error(`Could not load achievements (${error.code}).`);
  return (data ?? []) as UnlockedAchievement[];
}

/**
 * Persist a newly unlocked achievement.
 * Uses the anon client — RLS on spiritual_milestone_awards only allows SELECT
 * for authenticated users. Actual INSERT is done via the server-side
 * award_spiritual_milestone() function called from the backend.
 *
 * For now we record it client-side as a pending notification only.
 * The backend verifies and persists on next sync.
 * This function returns false if the achievement is already recorded locally.
 */
export function isPendingAchievement(
  code: string,
  unlocked: UnlockedAchievement[],
): boolean {
  return !unlocked.some(a => a.milestone_code === code);
}
