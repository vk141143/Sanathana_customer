import { createServiceClient, verifyRequestCustomer } from '../_shared/auth.ts';
import { consumeCustomerRateLimit } from '../_shared/rateLimit.ts';
import {
  bearerToken,
  corsHeaders,
  isAllowedOrigin,
  jsonResponse,
  readJsonObject,
} from '../_shared/http.ts';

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
    const deviceToken = typeof body?.token === 'string' ? body.token.trim() : '';
    if (deviceToken.length < 20 || deviceToken.length > 4096 || !/^[A-Za-z0-9:_-]+$/.test(deviceToken)) {
      return jsonResponse({ error: 'A valid device token is required.' }, 400, origin);
    }

    if (!await consumeCustomerRateLimit(service, customer.profile.id, 'device_token_register')) {
      return jsonResponse({ error: 'Too many device registrations. Please retry in one minute.' }, 429, origin);
    }

    const now = new Date().toISOString();
    const { data: existing, error: lookupError } = await service.from('user_device_tokens')
      .select('id,user_id')
      .eq('token', deviceToken)
      .maybeSingle();
    if (lookupError) {
      console.error('[register-device-token] Existing token lookup failed.');
      return jsonResponse({ error: 'Device registration could not be completed.' }, 503, origin);
    }
    if (existing && existing.user_id !== customer.profile.id) {
      return jsonResponse({ error: 'This device token is already registered to another account.' }, 409, origin);
    }

    const result = existing
      ? await service.from('user_device_tokens').update({
        is_active: true,
        last_seen_at: now,
        updated_at: now,
      }).eq('id', existing.id).eq('user_id', customer.profile.id)
      : await service.from('user_device_tokens').insert({
        user_id: customer.profile.id,
        token: deviceToken,
        platform: 'android',
        is_active: true,
        last_seen_at: now,
        updated_at: now,
      });
    const { error } = result;
    if (error) {
      console.error('[register-device-token] Database write failed.');
      return jsonResponse({ error: 'Device registration could not be completed.' }, 503, origin);
    }
    return jsonResponse({ registered: true }, 200, origin);
  } catch (error) {
    console.error('[register-device-token] Request failed:', error instanceof Error ? error.name : 'Unknown error');
    return jsonResponse({ error: 'Device registration could not be completed.' }, 500, origin);
  }
});
