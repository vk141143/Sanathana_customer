import {
  createServiceClient,
  deleteSupabaseUserAsAdmin,
} from '../_shared/auth.ts';
import { bearerToken, jsonResponse } from '../_shared/http.ts';

const BATCH_SIZE = 100;

Deno.serve(async request => {
  if (request.headers.has('Origin')) {
    return jsonResponse({ error: 'Browser requests are not allowed.' }, 403, null);
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, null);
  }

  const expectedSecret = Deno.env.get('ACCOUNT_DELETION_RECOVERY_SECRET');
  const suppliedSecret = bearerToken(request);
  if (!expectedSecret || !suppliedSecret || !constantTimeEqual(suppliedSecret, expectedSecret)) {
    return jsonResponse({ error: 'Authentication required.' }, 401, null);
  }

  try {
    const service = createServiceClient();
    let cursor: string | null = null;
    let processed = 0;
    let completed = 0;
    let pending = 0;

    while (true) {
      let query = service.from('customer_deletion_jobs')
        .select('id,auth_user_id')
        .order('id', { ascending: true })
        .limit(BATCH_SIZE);
      if (cursor) query = query.gt('id', cursor);

      const { data: jobs, error } = await query;
      if (error) {
        console.error('[reconcile-account-deletions] Pending jobs could not be loaded.');
        return jsonResponse({ error: 'Deletion recovery could not be completed.' }, 503, null);
      }
      if (!jobs?.length) break;
      cursor = jobs[jobs.length - 1].id;
      processed += jobs.length;

      for (const job of jobs) {
        try {
          if (job.auth_user_id) await deleteSupabaseUserAsAdmin(service, job.auth_user_id);

          const { error: attemptError } = await service.rpc('record_customer_deletion_attempt', {
            p_job_id: job.id,
          });
          if (attemptError) throw new Error('Deletion recovery attempt could not be recorded.');

          const { error: finishError } = await service.rpc('finish_customer_deletion', {
            p_job_id: job.id,
          });
          if (finishError) throw new Error('Deletion recovery job could not be finalized.');
          completed += 1;
        } catch (error) {
          pending += 1;
          const errorCode = error instanceof Error ? error.name : 'UnknownError';
          const { error: recordError } = await service.rpc('record_customer_deletion_attempt', {
            p_job_id: job.id,
            p_error_code: errorCode,
          });
          if (recordError) console.error('[reconcile-account-deletions] Retry state could not be updated.');
          console.error('[reconcile-account-deletions] A deletion remains pending:', errorCode);
        }
      }

      if (jobs.length < BATCH_SIZE) break;
    }

    return jsonResponse({ processed, completed, pending }, 200, null);
  } catch (error) {
    console.error(
      '[reconcile-account-deletions] Recovery request failed:',
      error instanceof Error ? error.name : 'Unknown error',
    );
    return jsonResponse({ error: 'Deletion recovery could not be completed.' }, 503, null);
  }
});

function constantTimeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  let difference = leftBytes.length ^ rightBytes.length;
  const length = Math.max(leftBytes.length, rightBytes.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0);
  }
  return difference === 0;
}
