import { cache } from './cache';

const pending = new Map<string, Promise<unknown>>();
/** Only for public catalogue content. Never cache sessions or private user data here. */
export function publicContent<T>(key: string, fetcher: () => Promise<T>, ttlMs = 60_000): Promise<T> {
  const cached = cache.get<T>(key);
  if (cached !== null) return Promise.resolve(cached);
  const existing = pending.get(key);
  if (existing) return existing as Promise<T>;
  const request = Promise.resolve().then(fetcher).then(value => {
    cache.set(key, value, ttlMs);
    return value;
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}
