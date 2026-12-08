import { supabase } from '../lib/supabase';
import { getCustomerAccessToken } from '../lib/customerAccessToken';

export type CustomerNotification = {
  id: string;
  title: string;
  body: string;
  target_type: 'all' | 'individual';
  sent_at: string;
  created_at: string;
};

export type CustomerNotificationPage = {
  notifications: CustomerNotification[];
  offset: number;
  limit: number;
  total: number;
  hasMore: boolean;
};

const PAGE_SIZE = 50;
const unreadCountRequests = new Map<string, Promise<number>>();

async function invokeFeed<T>(body: Record<string, unknown>, accessToken?: string): Promise<T> {
  const token = accessToken ?? await getCustomerAccessToken();
  if (!token) throw new Error('A valid customer session is required to load notifications.');
  const { data, error } = await supabase.functions.invoke('customer-notification-feed', {
    body,
    headers: { Authorization: `Bearer ${token}` },
  });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object') {
    throw new Error('The notification service returned an empty response.');
  }
  if ('error' in data && typeof data.error === 'string') throw new Error(data.error);
  return data as T;
}

export function listCustomerNotifications(
  offset = 0,
  limit = PAGE_SIZE,
): Promise<CustomerNotificationPage> {
  return invokeFeed<CustomerNotificationPage>({ action: 'list', offset, limit });
}

export async function listAllCustomerNotificationIds(): Promise<string[]> {
  const ids: string[] = [];
  let offset = 0;
  while (true) {
    const page = await listCustomerNotifications(offset, PAGE_SIZE);
    ids.push(...page.notifications.map(notification => notification.id));
    if (!page.hasMore) return ids;
    offset += page.notifications.length;
    if (page.notifications.length === 0) {
      throw new Error('The notification service returned an incomplete page.');
    }
  }
}

export async function countUnreadCustomerNotifications(seenIds: string[]): Promise<number> {
  const token = await getCustomerAccessToken();
  if (!token) throw new Error('A valid customer session is required to load notifications.');

  const requestKey = `${token}:${JSON.stringify([...new Set(seenIds)].sort())}`;
  const pending = unreadCountRequests.get(requestKey);
  if (pending) return pending;

  const request = invokeFeed<{ unreadCount: number }>({ action: 'unread_count', seenIds }, token)
    .then(result => {
      if (!Number.isInteger(result.unreadCount) || result.unreadCount < 0) {
        throw new Error('The notification service returned an invalid unread count.');
      }
      return result.unreadCount;
    })
    .finally(() => {
      if (unreadCountRequests.get(requestKey) === request) unreadCountRequests.delete(requestKey);
    });
  unreadCountRequests.set(requestKey, request);
  return request;
}
