/** @deprecated Use src/lib/auth.ts directly. Kept for test compatibility. */
export function authErrorMessage(error: unknown, fallback: string): string {
  if (!error || typeof error !== 'object') return fallback;
  const msg = (error as { message?: string }).message;
  return msg?.replace('Firebase: ', '') || fallback;
}
