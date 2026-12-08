import { supabase } from './supabase';

export async function getCustomerAccessToken(): Promise<string | null> {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error;
  return session?.access_token ?? null;
}
