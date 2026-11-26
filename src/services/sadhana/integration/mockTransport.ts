import type { ActivityTransport, ProgressTransport } from './contracts';
/** Explicitly constructed test/preview transport. Never imports Firebase or Supabase.
 * Default is pending, not a fabricated XP award. Scripts can model approved responses.
 */
export function createMockTransport(overrides: Partial<ActivityTransport & ProgressTransport> = {}): ActivityTransport & ProgressTransport {
  return {
    submit: async request => ({ status: 'pending', submissionId: `mock:${request.idempotencyKey}`, retryAfterMs: 1000 }),
    reconcile: async () => null,
    read: async () => null,
    ...overrides,
  };
}
