import { supabase } from '../lib/supabase';
import { getCustomerAccessToken } from '../lib/customerAccessToken';
import {
  accountDeletionErrorMessage,
  parseAccountDeletionResult,
  type AccountDeletionResult,
} from '../lib/accountDeletionResponse';

export async function deleteCurrentAccount(): Promise<AccountDeletionResult> {
  const token = await getCustomerAccessToken();
  if (!token) throw new Error('A valid customer session is required to delete your account.');

  const { data, error } = await supabase.functions.invoke('delete-account', {
    body: {},
    headers: { Authorization: `Bearer ${token}` },
  });
  if (error) {
    const message = error.message ?? '';
    if (/Failed to send a request|Failed to fetch|NetworkError/i.test(message)) {
      throw new Error('Could not reach the account deletion service. Check your connection and try again.');
    }
    if (error.context instanceof Response) {
      const response = error.context.clone();
      const body: unknown = await response.json().catch(() => null);
      throw new Error(accountDeletionErrorMessage(response.status, body, message));
    }
    throw new Error(message || 'The account deletion request failed.');
  }
  return parseAccountDeletionResult(data);
}
