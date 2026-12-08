import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { decodeJwt } from 'npm:jose@5.9.6';
import {
  resolveCustomerIdentity,
  authTimeFromTokenClaims,
  type CustomerProfile,
  type VerifiedCustomerToken,
} from './identity.ts';

export interface VerifiedRequestCustomer {
  token: VerifiedCustomerToken;
  profile: CustomerProfile | null;
  accessToken: string;
}

export class SupabaseAuthAdminDeleteError extends Error {
  constructor(
    readonly status: number | undefined,
    readonly code: string | null,
  ) {
    super('Supabase identity deletion failed.');
    this.name = 'SupabaseAuthAdminDeleteError';
  }
}

export function createServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceRoleKey) {
    throw new Error('Supabase function credentials are not configured.');
  }
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function deleteSupabaseUserAsAdmin(
  service: SupabaseClient,
  userId: string,
): Promise<void> {
  const { error } = await service.auth.admin.deleteUser(userId);
  if (error && error.status !== 404) {
    throw new SupabaseAuthAdminDeleteError(error.status, error.code ?? null);
  }
}

export async function verifyRequestCustomer(
  accessToken: string,
  service: SupabaseClient,
): Promise<VerifiedRequestCustomer | null> {
  const resolved = await resolveCustomerIdentity(
    accessToken,
    token => verifySupabaseToken(token, service),
    token => findCustomerProfile(token, service),
  );
  return resolved ? { ...resolved, accessToken } : null;
}

async function verifySupabaseToken(
  token: string,
  service: SupabaseClient,
): Promise<VerifiedCustomerToken | null> {
  const { data, error } = await service.auth.getUser(token);
  if (error) {
    if (error.status === 401 || error.status === 403) return null;
    throw new Error('Supabase Auth could not verify the request.');
  }
  if (!data.user) return null;

  const claims = decodeJwt(token);
  return {
    subject: data.user.id,
    email: data.user.email ?? null,
    authTime: authTimeFromTokenClaims(claims),
  };
}

async function findCustomerProfile(
  token: VerifiedCustomerToken,
  service: SupabaseClient,
): Promise<CustomerProfile | null> {
  const { data, error } = await service.from('users')
    .select('id,email,firebase_uid,full_name')
    .eq('id', token.subject)
    .maybeSingle();

  if (error) throw new Error('Customer profile lookup failed.');
  if (!data) return null;
  return {
    id: String(data.id),
    email: String(data.email),
    legacyFirebaseUid: typeof data.firebase_uid === 'string' ? data.firebase_uid : null,
    fullName: typeof data.full_name === 'string' ? data.full_name : '',
  };
}
