import React, { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import { createSadhanaClient, type SadhanaClient } from '../../services/sadhana/integration/client';

const blockedClient = createSadhanaClient(null);
const Context = createContext<SadhanaClient>(blockedClient);
export function UnifiedSadhanaProvider({ client, subscribeAuth, children }: {
  client: SadhanaClient; subscribeAuth: (listener: (uid: string | null) => void) => () => void; children: React.ReactNode;
}) {
  useEffect(() => {
    const unsubscribe = subscribeAuth(uid => client.setAccount(uid));
    const refresh = () => { if (document.visibilityState === 'visible') void client.refresh(); };
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    // Refresh across midnight without deriving reward dates in the browser.
    const timer = window.setInterval(refresh, 60000);
    return () => { unsubscribe(); client.setAccount(null); window.clearInterval(timer); window.removeEventListener('online', refresh); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [client, subscribeAuth]);
  return <Context.Provider value={client}>{children}</Context.Provider>;
}
export function useUnifiedSadhana() {
  const client = useContext(Context);
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  return { client, ...state };
}
