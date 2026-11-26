import { getApiUrl } from '../lib/api';
import { getSessionToken } from '../lib/auth';

export async function profileRequest(method: 'GET' | 'PUT', details?: { full_name: string; mobile: string }) {
  const token = getSessionToken();
  if (!token) throw new Error('Please sign in again to complete your profile.');

  const res = await fetch(getApiUrl(method === 'GET' ? '/api/auth/me' : '/api/auth/profile'), {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(method === 'PUT' ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(method === 'PUT' && details ? { body: JSON.stringify({ fullName: details.full_name, mobile: details.mobile }) } : {}),
    credentials: 'omit',
    cache: 'no-store',
  });

  if (!res.ok) {
    if (res.status === 401) throw new Error('Please sign in again to complete your profile.');
    const j = await res.json().catch(() => ({}));
    throw new Error(j.message || `Profile request failed (${res.status})`);
  }

  const data = await res.json();
  // Normalise to the shape callers expect
  if (method === 'PUT') return data.user ?? data;
  return {
    full_name: data.fullName,
    email: data.email,
    avatar_url: data.avatarUrl,
    day_streak: data.dayStreak,
    books_read: data.booksRead,
    events_count: data.eventsCount,
    chant_count: data.chantCount,
  };
}
