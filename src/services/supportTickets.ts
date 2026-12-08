import { supabase } from '../lib/supabase';
import { getCustomerAccessToken } from '../lib/customerAccessToken';
import { toFunctionError } from '../lib/supabaseFunctionError';

export interface SupportTicket {
  id: string;
  title: string;
  description: string;
  status: 'Open' | 'In Progress' | 'Resolved' | 'Closed';
  admin_reply: string | null;
  user_name: string;
  user_email: string;
  created_at: string;
  updated_at: string;
}

async function invokeSupport<T>(body: Record<string, unknown>): Promise<T> {
  const token = await getCustomerAccessToken();
  if (!token) throw new Error('A valid customer session is required to contact support.');

  const { data, error } = await supabase.functions.invoke('support-tickets', {
    body,
    headers: { Authorization: `Bearer ${token}` },
  });
  if (error) throw await toFunctionError(error);
  if (!data || typeof data !== 'object') {
    throw new Error('The support service returned an empty response.');
  }
  if ('error' in data && typeof data.error === 'string') throw new Error(data.error);
  return data as T;
}

export async function listSupportTickets(): Promise<SupportTicket[]> {
  const response = await invokeSupport<{ tickets: SupportTicket[] }>({ action: 'list' });
  if (!Array.isArray(response.tickets)) {
    throw new Error('The support service returned an invalid ticket list.');
  }
  return response.tickets;
}

export async function createSupportTicket(title: string, description: string): Promise<SupportTicket> {
  const response = await invokeSupport<{ ticket: SupportTicket }>({
    action: 'create',
    title,
    description,
  });
  if (!response.ticket?.id) throw new Error('The support service returned an invalid ticket.');
  return response.ticket;
}

export async function updateSupportTicket(
  id: string,
  title: string,
  description: string,
): Promise<SupportTicket> {
  const response = await invokeSupport<{ ticket: SupportTicket }>({
    action: 'update',
    id,
    title,
    description,
  });
  if (!response.ticket?.id) throw new Error('The support service returned an invalid ticket.');
  return response.ticket;
}

export async function deleteSupportTicket(id: string): Promise<void> {
  const response = await invokeSupport<{ deleted: boolean }>({ action: 'delete', id });
  if (response.deleted !== true) throw new Error('The support service did not confirm ticket deletion.');
}
