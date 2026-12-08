import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

export type CustomerRateLimitAction = 'device_token_register' | 'support_ticket_create';

export async function consumeCustomerRateLimit(
  service: SupabaseClient,
  userId: string,
  action: CustomerRateLimitAction,
): Promise<boolean> {
  const { data, error } = await service.rpc('consume_customer_rate_limit', {
    p_user_id: userId,
    p_action: action,
  });
  if (error || typeof data !== 'boolean') {
    console.error('[rate-limit] Customer limit could not be verified.');
    throw new Error('Rate limiting is temporarily unavailable.');
  }
  return data;
}
