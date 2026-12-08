import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { createPracticeChantCatalogue } from '../../lib/practiceChantCatalog';
import { usePracticeChants } from '../chant/usePracticeChants';

const catalogue = createPracticeChantCatalogue(supabase, 'mantra');
export function useAlbumChants(enabled: boolean) {
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => setRevision(value => value + 1), []);
  const load = useCallback(() => enabled ? catalogue.list() : Promise.resolve([]), [enabled]);
  const result = usePracticeChants(load, revision);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => { if (document.visibilityState === 'visible') retry(); };
    const channel = supabase.channel('albums-chant-practices')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sadhana_practices' }, retry)
      .subscribe();
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    // Also refresh installations where the table is not enabled for Realtime.
    const timer = window.setInterval(refresh, 30000);
    return () => {
      void supabase.removeChannel(channel);
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled, retry]);
  return { ...result, retry };
}
