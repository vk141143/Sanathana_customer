import { createServiceClient, verifyRequestCustomer } from '../_shared/auth.ts';
import { consumeCustomerRateLimit } from '../_shared/rateLimit.ts';
import {
  bearerToken,
  corsHeaders,
  isAllowedOrigin,
  jsonResponse,
  readJsonObject,
  validUuid,
} from '../_shared/http.ts';

const MAX_TITLE_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 10_000;
const TICKET_COLUMNS = 'id,title,description,status,admin_reply,user_name,user_email,created_at,updated_at';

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
    const email = customer.token.email?.trim();
    if (!email) return jsonResponse({ error: 'A verified account email is required.' }, 403, origin);

    if (action === 'list') {
      const { data, error } = await service.from('support_tickets')
        .select(TICKET_COLUMNS)
        .eq('user_id', customer.profile.id)
        .order('created_at', { ascending: false });
      if (error) {
        console.error('[support-tickets] List query failed.');
        return jsonResponse({ error: 'Support tickets could not be loaded.' }, 500, origin);
      }
      return jsonResponse({ tickets: data ?? [] }, 200, origin);
    }

    if (action === 'create') {
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      if (!title || title.length > MAX_TITLE_LENGTH
        || !description || description.length > MAX_DESCRIPTION_LENGTH) {
        return jsonResponse({ error: 'Enter a title and a description within the allowed length.' }, 400, origin);
      }

      if (!await consumeCustomerRateLimit(service, customer.profile.id, 'support_ticket_create')) {
        return jsonResponse({ error: 'Too many support requests. Please retry in 10 minutes.' }, 429, origin);
      }

      const { data, error } = await service.from('support_tickets').insert({
        user_id: customer.profile.id,
        title,
        description,
        user_email: email,
        user_name: customer.profile.fullName || email,
      }).select(TICKET_COLUMNS).single();
      if (error) {
        console.error('[support-tickets] Create query failed.');
        return jsonResponse({ error: 'Support ticket could not be submitted.' }, 500, origin);
      }
      return jsonResponse({ ticket: data }, 201, origin);
    }

    if (action === 'update' || action === 'delete') {
      if (!validUuid(body.id)) return jsonResponse({ error: 'A valid ticket ID is required.' }, 400, origin);
      if (action === 'delete') {
        const { data, error } = await service.from('support_tickets')
          .delete()
          .eq('id', body.id)
          .eq('user_id', customer.profile.id)
          .eq('status', 'Open')
          .select('id');
        if (error) {
          console.error('[support-tickets] Delete query failed.');
          return jsonResponse({ error: 'Support ticket could not be deleted.' }, 500, origin);
        }
        if (!data?.length) return jsonResponse({ error: 'Ticket not found or no longer editable.' }, 404, origin);
        return jsonResponse({ deleted: true }, 200, origin);
      }

      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      if (!title || title.length > MAX_TITLE_LENGTH
        || !description || description.length > MAX_DESCRIPTION_LENGTH) {
        return jsonResponse({ error: 'Enter a title and a description within the allowed length.' }, 400, origin);
      }
      const { data, error } = await service.from('support_tickets')
        .update({ title, description })
        .eq('id', body.id)
        .eq('user_id', customer.profile.id)
        .eq('status', 'Open')
        .select(TICKET_COLUMNS)
        .maybeSingle();
      if (error) {
        console.error('[support-tickets] Update query failed.');
        return jsonResponse({ error: 'Support ticket could not be updated.' }, 500, origin);
      }
      if (!data) return jsonResponse({ error: 'Ticket not found or no longer editable.' }, 404, origin);
      return jsonResponse({ ticket: data }, 200, origin);
    }

    return jsonResponse({ error: 'Unsupported support-ticket action.' }, 400, origin);
  } catch (error) {
    console.error('[support-tickets] Request failed:', error instanceof Error ? error.name : 'Unknown error');
    return jsonResponse({ error: 'Support tickets could not be processed.' }, 500, origin);
  }
});
