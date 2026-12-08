import {
  createServiceClient,
  deleteSupabaseUserAsAdmin,
  verifyRequestCustomer,
} from '../_shared/auth.ts';
import { hasRecentAuthentication } from '../_shared/identity.ts';
import {
  bearerToken,
  corsHeaders,
  isAllowedOrigin,
  jsonResponse,
} from '../_shared/http.ts';

Deno.serve(async request => {
  const origin = request.headers.get('Origin');
  if (request.method === 'OPTIONS') {
    if (!isAllowedOrigin(origin)) {
      return jsonResponse({ error: 'Origin not allowed.' }, 403, origin);
    }
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (!isAllowedOrigin(origin)) return jsonResponse({ error: 'Origin not allowed.' }, 403, origin);
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405, origin);
  const contentLength = Number(request.headers.get('Content-Length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > 1024) {
    return jsonResponse({ error: 'Request body is too large.' }, 413, origin);
  }

  let stage = 'service_client';
  let authIdentityDeleted = false;
  try {
    const token = bearerToken(request);
    if (!token) return jsonResponse({ error: 'Authentication required.' }, 401, origin);
    const service = createServiceClient();
    stage = 'customer_verification';
    const customer = await verifyRequestCustomer(token, service);
    if (!customer) return jsonResponse({ error: 'Invalid authentication token.' }, 401, origin);
    stage = 'recent_authentication';
    if (!hasRecentAuthentication(customer.token.authTime)) {
      return jsonResponse({
        error: 'Please sign in again before deleting your account.',
        code: 'reauthentication_required',
      }, 401, origin);
    }
    if (customer.profile && customer.profile.id !== customer.token.subject) {
      return jsonResponse({ error: 'Customer profile does not match the signed-in account.' }, 403, origin);
    }

    stage = 'begin_customer_deletion';
    const { data: jobRows, error: beginError } = await service.rpc('begin_customer_deletion', {
      p_user_id: customer.profile?.id ?? null,
      p_auth_user_id: customer.token.subject,
    });
    if (beginError) {
      if (beginError.code === '23503') {
        return jsonResponse({
          error: 'This account owns managed media that must be transferred or removed by support before deletion.',
        }, 409, origin);
      }
      console.error('[delete-account] begin_customer_deletion failed.', safeErrorDetails(beginError));
      return jsonResponse({
        error: 'Account data could not be deleted. No sign-in identity was removed.',
        code: 'data_cleanup_failed',
        deleted: false,
        recoveryPending: false,
      }, 503, origin);
    }

    const job = Array.isArray(jobRows) ? jobRows[0] : jobRows;
    if (!job || typeof job.job_id !== 'string') {
      console.error('[delete-account] begin_customer_deletion returned no deletion job.');
      return jsonResponse({
        error: 'Account deletion could not be completed.',
        code: 'deletion_status_unknown',
      }, 503, origin);
    }

    try {
      stage = 'deletion_job_identity_validation';
      if (job.auth_user_id !== customer.token.subject
        || (job.profile_id !== null && job.profile_id !== customer.token.subject)) {
        throw new Error('Deletion job identity does not match the verified Supabase account.');
      }
      stage = 'auth_user_deletion';
      await deleteSupabaseUserAsAdmin(service, customer.token.subject);
      authIdentityDeleted = true;
    } catch (error) {
      const errorDetails = safeErrorDetails(error);
      try {
        const { error: recordError } = await service.rpc('record_customer_deletion_attempt', {
          p_job_id: job.job_id,
          p_error_code: errorDetails.code ?? errorDetails.name,
        });
        if (recordError) {
          console.error('[delete-account] Recovery state update failed.', safeErrorDetails(recordError));
        }
      } catch (recordError) {
        console.error('[delete-account] Recovery state update threw.', safeErrorDetails(recordError));
      }
      console.error('[delete-account] Identity deletion is pending.', {
        stage,
        ...errorDetails,
      });
      return jsonResponse({
        error: 'Your app data was removed, but sign-in cleanup is pending. Do not retry repeatedly; contact support if you remain signed in.',
        code: 'deletion_recovery_pending',
        deleted: false,
        recoveryPending: true,
      }, 503, origin);
    }

    stage = 'record_deletion_attempt';
    const { error: attemptError } = await service.rpc('record_customer_deletion_attempt', {
      p_job_id: job.job_id,
    });
    if (attemptError) {
      console.error('[delete-account] Successful deletion attempt could not be recorded.', safeErrorDetails(attemptError));
    }

    stage = 'finish_customer_deletion';
    const { error: finishError } = await service.rpc('finish_customer_deletion', {
      p_job_id: job.job_id,
    });
    if (finishError) {
      console.error('[delete-account] finish_customer_deletion failed.', safeErrorDetails(finishError));
      return jsonResponse({ deleted: true, recoveryPending: true }, 200, origin);
    }
    return jsonResponse({ deleted: true, recoveryPending: false }, 200, origin);
  } catch (error) {
    console.error('[delete-account] Request failed.', {
      stage,
      ...safeErrorDetails(error),
    });
    if (authIdentityDeleted) {
      return jsonResponse({ deleted: true, recoveryPending: true }, 200, origin);
    }
    return jsonResponse({
      error: 'Account deletion could not be completed.',
      code: 'deletion_status_unknown',
    }, 503, origin);
  }
});

function safeErrorDetails(error: unknown): {
  name: string;
  code?: string;
  status?: number;
} {
  const details: { name: string; code?: string; status?: number } = {
    name: error instanceof Error ? error.name : 'UnknownError',
  };
  if (!error || typeof error !== 'object') return details;
  if ('code' in error && typeof error.code === 'string') details.code = error.code;
  if ('status' in error && typeof error.status === 'number') details.status = error.status;
  return details;
}
