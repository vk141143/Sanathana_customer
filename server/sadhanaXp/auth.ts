import { createClient } from '@supabase/supabase-js';
import { XpError, type Principal } from './contracts';

export type TokenVerifier = (token: string) => Promise<string | null>;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createSupabaseVerifier(
  url: string | undefined,
  anonKey: string | undefined,
  verify?: TokenVerifier,
) {
  return async (authorization: string | undefined): Promise<Principal> => {
    const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) throw new XpError('AUTH_REQUIRED', 401);
    if (!url || !anonKey || !url.startsWith('https://')) {
      throw new XpError('AUTH_UNAVAILABLE', 503);
    }

    try {
      let userId: string | null;
      if (verify) {
        userId = await verify(token);
      } else {
        const client = createClient(url, anonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data, error } = await client.auth.getUser(token);
        if (error) {
          if (error.status === 401 || error.status === 403) throw new XpError('AUTH_INVALID', 401);
          throw new XpError('AUTH_UNAVAILABLE', 503);
        }
        userId = data.user?.id ?? null;
      }

      if (!userId || !uuid.test(userId)) throw new XpError('AUTH_INVALID', 401);
      return { uid: userId };
    } catch (error) {
      if (error instanceof XpError) throw error;
      throw new XpError('AUTH_UNAVAILABLE', 503);
    }
  };
}
