import { createServiceClient, verifyRequestCustomer } from '../_shared/auth.ts';
import {
  bearerToken,
  corsHeaders,
  isAllowedOrigin,
  jsonResponse,
  readJsonObject,
  validUuid,
} from '../_shared/http.ts';

const PAGE_SIZE = 50;
const MAX_SEEN_IDS = 10_000;

Deno.serve(async request => {
  const origin = request.headers.get('Origin');
  if (!isAllowedOrigin(origin)) return jsonResponse({ error: 'Origin not allowed.' }, 403, origin);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405, origin);

  try {
    const token = bearerToken(request);
    if (!token) return jsonResponse({ error: 'Authentication required.' }, 401, origin);
    const service = createServiceClient();
    const customer = await verifyRequestCustomer(token, service);
    if (!customer) return jsonResponse({ error: 'Invalid authentication token.' }, 401, origin);
    if (!customer.profile) return jsonResponse({ error: 'Customer profile not found.' }, 403, origin);

    const body = await readJsonObject(request);
    const action = body?.action;
    if (action === 'list') {
      const offset = Number.isInteger(body?.offset) && Number(body?.offset) >= 0
        ? Number(body?.offset)
        : 0;
      const limit = Number.isInteger(body?.limit)
        ? Math.min(Math.max(Number(body?.limit), 1), PAGE_SIZE)
        : PAGE_SIZE;
      const { data, error, count } = await service
        .from('notifications')
        .select('id,title,body,target_type,sent_at,created_at', { count: 'exact' })
        .or(`target_type.eq.all,target_user_ids.cs.{${customer.profile.id}}`)
        .or('status.is.null,status.eq.accepted,status.eq.partial')
        .order('sent_at', { ascending: false, nullsFirst: false })
        .range(offset, offset + limit - 1);
      if (error) {
        console.error('[customer-notification-feed] List query failed.');
        return jsonResponse({ error: 'Notifications could not be loaded.' }, 500, origin);
      }

      const notifications = (data ?? []).map(item => ({
        ...item,
        sent_at: item.sent_at ?? item.created_at,
      }));
      const total = count ?? 0;
      return jsonResponse({
        notifications,
        offset,
        limit,
        total,
        hasMore: offset + notifications.length < total,
      }, 200, origin);
    }

    if (action === 'unread_count') {
      if (!Array.isArray(body?.seenIds)
        || body.seenIds.length > MAX_SEEN_IDS
        || !body.seenIds.every(validUuid)) {
        return jsonResponse({ error: 'Invalid notification read-state data.' }, 400, origin);
      }
      const seenIds = [...new Set(body.seenIds)];
      const scope = `target_type.eq.all,target_user_ids.cs.{${customer.profile.id}}`;
      const totalResult = await service
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .or(scope)
        .or('status.is.null,status.eq.accepted,status.eq.partial');
      if (totalResult.error) {
        console.error('[customer-notification-feed] Unread count query failed.');
        return jsonResponse({ error: 'Notification count could not be loaded.' }, 500, origin);
      }

      let seenCount = 0;
      for (let index = 0; index < seenIds.length; index += 200) {
        const chunk = seenIds.slice(index, index + 200);
        const result = await service
          .from('notifications')
          .select('id', { count: 'exact', head: true })
          .or(scope)
          .or('status.is.null,status.eq.accepted,status.eq.partial')
          .in('id', chunk);
        if (result.error) {
          console.error('[customer-notification-feed] Read-state query failed.');
          return jsonResponse({ error: 'Notification count could not be loaded.' }, 500, origin);
        }
        seenCount += result.count ?? 0;
      }
      return jsonResponse({
        unreadCount: Math.max(0, (totalResult.count ?? 0) - seenCount),
      }, 200, origin);
    }

    return jsonResponse({ error: 'Unsupported notification action.' }, 400, origin);
  } catch (error) {
    console.error('[customer-notification-feed] Request failed:', error instanceof Error ? error.name : 'Unknown error');
    return jsonResponse({ error: 'Notifications could not be loaded.' }, 500, origin);
  }
});
