import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../../lib/firebase';
import { supabase } from '../../lib/supabase';
import type { ChantMe } from '../../lib/chant';
import type { MeditationHistory } from '../../services/practiceHistoryTypes';
import { loadProgress } from '../../services/sadhana/SadhanaProgressEngine';
import type { SadhanaProgress } from '../../services/sadhana/progressTypes';
import { practiceSessionStore, type CustomerHistoryCategory, type CustomerPracticeActivityPage } from '../../services/sadhana/practiceSessions';
import { resolveCanonicalCustomer } from '../../lib/auth';

export type ProgressSnapshot = Partial<SadhanaProgress>;
export type PracticeHistoryStatus = 'loading' | 'available' | 'unavailable';
const historyCategories: CustomerHistoryCategory[] = ['japa', 'mantra', 'gratitude', 'scripture_reading'];

/** Returns the best available user ID:
 *  - Firebase UID for existing users (already have sadhana_progress rows keyed by firebase_uid)
 *  - Supabase UUID for new users registered via Supabase Auth OTP
 */
async function resolveUid(): Promise<string | null> {
  const identity = await resolveCanonicalCustomer();
  return identity?.uid ?? null;
}

export function useSadhanaOverview() {
  const [identityReady, setIdentityReady] = useState(false);
  const identityRef = useRef<string | null | undefined>(undefined);
  const [uid, setUid] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<ProgressSnapshot | null>(null);
  const [meditation, setMeditation] = useState<MeditationHistory | null>(null);
  const [chant, setChant] = useState<ChantMe | null>(null);
  const [practiceHistory, setPracticeHistory] = useState<Partial<Record<CustomerHistoryCategory, CustomerPracticeActivityPage>>>({});
  const [practiceHistoryStatus, setPracticeHistoryStatus] = useState<Record<CustomerHistoryCategory, PracticeHistoryStatus>>({
    japa: 'loading', mantra: 'loading', gratitude: 'loading', scripture_reading: 'loading',
  });
  const [errors, setErrors] = useState<string[]>([]);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  // Listen to both Firebase and Supabase auth changes
  useEffect(() => {
    let active = true;
    let generation = 0;
    const resolve = async () => {
      const request = ++generation;
      try {
        const resolvedUid = await resolveUid();
        if (!active || request !== generation) return;
        if (identityRef.current !== resolvedUid) {
          identityRef.current = resolvedUid;
          setProgress(null); setMeditation(null); setChant(null); setPracticeHistory({}); setErrors([]);
          setPracticeHistoryStatus(Object.fromEntries(historyCategories.map(category => [category, resolvedUid ? 'loading' : 'unavailable'])) as Record<CustomerHistoryCategory, PracticeHistoryStatus>);
          setUid(resolvedUid);
        }
        setIdentityReady(true);
      } catch (error) {
        if (!active || request !== generation) return;
        setErrors([error instanceof Error ? error.message : 'Could not restore your account.']);
        setIdentityReady(true); setLoading(false);
      }
    };
    const unsubFirebase = onAuthStateChanged(auth, () => { void resolve(); });
    // Defer SDK calls until the auth callback releases its session lock.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => { queueMicrotask(() => { if (active) void resolve(); }); });
    return () => { active = false; unsubFirebase(); subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    let alive = true;
    if (!identityReady) return;
    if (!uid) { setLoading(false); return; }
    setLoading(true);
    setPracticeHistoryStatus(Object.fromEntries(historyCategories.map(category => [category, 'loading'])) as Record<CustomerHistoryCategory, PracticeHistoryStatus>);
    Promise.allSettled([
      loadProgress(uid, true),
      ...historyCategories.map(category => practiceSessionStore.loadCategoryHistory(category)),
    ]).then(([snapshot, ...savedHistory]) => {
      if (!alive) return;
      const issues: string[] = [];
      if (snapshot.status === 'fulfilled') setProgress(snapshot.value);
      else { setProgress(null); issues.push('Sadhana progress could not be loaded.'); }
      const histories: Partial<Record<CustomerHistoryCategory, CustomerPracticeActivityPage>> = {};
      const statuses = {} as Record<CustomerHistoryCategory, PracticeHistoryStatus>;
      savedHistory.forEach((result, index) => {
        const category = historyCategories[index];
        if (result.status === 'fulfilled') {
          histories[category] = result.value;
          statuses[category] = 'available';
        } else {
          statuses[category] = 'unavailable';
          issues.push(`Saved ${category.replace('_', ' ')} activity is unavailable.`);
        }
      });
      setPracticeHistory(histories);
      setPracticeHistoryStatus(statuses);
      setErrors(issues); setLoading(false);
    });
    return () => { alive = false; };
  }, [uid, revision, identityReady]);

  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => {
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refresh]);
  return { uid, progress, meditation, chant, practiceHistory, practiceHistoryStatus, loading, errors, refresh };
}
