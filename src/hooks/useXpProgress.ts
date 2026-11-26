import { useEffect, useState } from 'react';
import { loadProgress, getCurrentLevel } from '../services/sadhana/SadhanaProgressEngine';
import type { SadhanaProgress, LevelInfo } from '../services/sadhana/progressTypes';

export interface XpProgressState {
  loading: boolean;
  error: string | null;
  progress: SadhanaProgress | null;
  level: LevelInfo | null;
  uid: string | null;
}

function getStoredUid(): string | null {
  try {
    const saved = localStorage.getItem('sanatana_user');
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    return parsed?.isLoggedIn ? (parsed.id ?? null) : null;
  } catch { return null; }
}

export function useXpProgress(): XpProgressState {
  const [uid, setUid] = useState<string | null>(getStoredUid);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<SadhanaProgress | null>(null);

  useEffect(() => {
    const onStorage = () => setUid(getStoredUid());
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!uid) { setLoading(false); setProgress(null); return; }
    let alive = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await loadProgress(uid, true);
        if (alive) { setProgress(data); setLoading(false); }
      } catch (cause) {
        if (alive) {
          setProgress(null);
          setError(cause instanceof Error ? cause.message : 'XP progress could not be loaded.');
          setLoading(false);
        }
      }
    };
    void load();
    const refresh = () => void load();
    const onVisibility = () => { if (document.visibilityState === 'visible') void load(); };
    window.addEventListener('xp-progress', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      alive = false;
      window.removeEventListener('xp-progress', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [uid]);

  const level = progress ? getCurrentLevel(progress.total_xp) : null;
  return { loading, error, progress, level, uid };
}
