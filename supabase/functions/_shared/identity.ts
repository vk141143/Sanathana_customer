export interface VerifiedCustomerToken {
  subject: string;
  email: string | null;
  authTime: number | null;
}

export interface CustomerProfile {
  id: string;
  email: string;
  legacyFirebaseUid: string | null;
  fullName: string;
}

export interface CustomerIdentity {
  token: VerifiedCustomerToken;
  profile: CustomerProfile | null;
}

export async function resolveCustomerIdentity(
  bearerToken: string,
  verifySupabaseToken: (token: string) => Promise<VerifiedCustomerToken | null>,
  findProfile: (token: VerifiedCustomerToken) => Promise<CustomerProfile | null>,
): Promise<CustomerIdentity | null> {
  const token = await verifySupabaseToken(bearerToken);
  if (!token) return null;

  const profile = await findProfile(token);
  return { token, profile };
}

export function hasRecentAuthentication(
  authTime: number | null,
  nowSeconds = Math.floor(Date.now() / 1000),
  maximumAgeSeconds = 600,
): boolean {
  return authTime !== null
    && Number.isFinite(authTime)
    && authTime <= nowSeconds + 60
    && nowSeconds - authTime <= maximumAgeSeconds;
}

export function authTimeFromTokenClaims(
  claims: { auth_time?: unknown; amr?: unknown },
): number | null {
  if (typeof claims.auth_time === 'number' && Number.isFinite(claims.auth_time)) {
    return claims.auth_time;
  }
  if (!Array.isArray(claims.amr)) return null;

  const timestamps = claims.amr.flatMap(entry => {
    if (!entry || typeof entry !== 'object' || !('timestamp' in entry)) return [];
    const timestamp = entry.timestamp;
    return typeof timestamp === 'number' && Number.isFinite(timestamp) ? [timestamp] : [];
  });
  return timestamps.length ? Math.max(...timestamps) : null;
}
