import { getSessionToken } from '../lib/auth';
import { createAuthoritativeXpClient } from './authoritativeXpClient';

import { phase2Features } from '../lib/phase2Features';

export const customerXpEnabled = phase2Features.xp && import.meta.env.VITE_CUSTOMER_XP_ENABLED === 'true';
export const customerXp = createAuthoritativeXpClient('/api/sadhana-xp', async () => {
  const token = getSessionToken();
  if (!token) throw new Error('Sign in to view your XP.');
  return token;
});

export async function initializeCustomerXp(ownerUserId: string): Promise<'initialized' | 'existing' | 'legacy_requires_reconciliation' | 'unavailable'> {
  if (!customerXpEnabled) return 'unavailable';
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const result = await customerXp.initialize(timezone);
    return result.status;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/\(409\)/.test(message)) return 'legacy_requires_reconciliation';
    return 'unavailable';
  }
}

export async function confirmCustomerXp(category: 'meditation' | 'japa', sourceId: string, ownerUserId: string) {
  if (!customerXpEnabled || !getSessionToken()) return;
  try {
    await customerXp.complete({ category, sourceId, idempotencyKey: sourceId });
  } catch {
    try { localStorage.setItem(`customer-xp:${ownerUserId}:${sourceId}`, category); } catch { /* storage unavailable */ }
  } finally {
    window.dispatchEvent(new Event('customer-xp-progress'));
    window.dispatchEvent(new Event('xp-progress'));
  }
}

export async function retryCustomerXp(ownerUserId: string) {
  if (!customerXpEnabled || !getSessionToken()) return;
  const prefix = `customer-xp:${ownerUserId}:`;
  let keys: string[];
  try { keys = Object.keys(localStorage).filter(key => key.startsWith(prefix)); } catch { return; }
  for (const key of keys) {
    const category = localStorage.getItem(key);
    if (category !== 'japa' && category !== 'meditation') continue;
    const sourceId = key.slice(prefix.length);
    try {
      await customerXp.complete({ category, sourceId, idempotencyKey: sourceId });
      localStorage.removeItem(key);
    } catch { /* keep for later retry */ }
  }
}
