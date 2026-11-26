import type { AccountContext, ActivityIntent, ActivitySubmissionRequest, ActivityTransport, CompletionResponse, ProgressQuery, ProgressSnapshot, ProgressTransport, SubmissionState } from './contracts';
import { parseActivity, parseCompletion, parseProgress, parseProgressQuery } from './validators';

export class TransportFailure extends Error {
  constructor(message: string, public readonly retryable: boolean) { super(message); }
}
export interface RetryPolicy { maxAttempts: number; baseDelayMs: number; maxDelayMs: number }
export const defaultRetryPolicy: RetryPolicy = { maxAttempts: 4, baseDelayMs: 1000, maxDelayMs: 30000 };
interface Entry {
  request: ActivitySubmissionRequest; attempts: number; retryAt: number;
  reconcile: boolean; state: SubmissionState;
}
const identity = (r: ActivitySubmissionRequest) => JSON.stringify([r.actor.uid, r.sourceKind, r.sourceSessionId]);
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  return JSON.stringify(value);
};
const sameAccount = (a: AccountContext | null, b: AccountContext) => !!a && a.uid === b.uid && a.revision === b.revision;

/** In-memory preparation coordinator. Nothing is activated or scheduled automatically.
 * No tokens are accepted/stored. Reload persistence awaits an approved storage/privacy contract.
 * The auth adapter MUST increment revision for every auth transition.
 */
export function createActivityService(options: {
  transport: ActivityTransport;
  account: () => AccountContext | null;
  now?: () => number;
  key?: () => string;
  retry?: RetryPolicy;
}) {
  const entries = new Map<string, Entry>();
  const intents = new Map<string, string>();
  const inFlight = new Map<string, Promise<SubmissionState>>();
  const now = options.now ?? Date.now;
  const retry = { ...(options.retry ?? defaultRetryPolicy) };
  if (!Number.isSafeInteger(retry.maxAttempts) || retry.maxAttempts < 1 || retry.maxAttempts > 20 ||
      !Number.isSafeInteger(retry.baseDelayMs) || retry.baseDelayMs < 1 ||
      !Number.isSafeInteger(retry.maxDelayMs) || retry.maxDelayMs < retry.baseDelayMs) throw new Error('Invalid retry policy.');
  function owned(key: string): Entry {
    const entry = entries.get(key);
    if (!entry || options.account()?.uid !== entry.request.actor.uid) throw new Error('Activity is unavailable for this account.');
    return entry;
  }
  function wait(entry: Entry, serverDelay = 0): SubmissionState {
    const delay = Math.max(serverDelay, Math.min(retry.maxDelayMs, retry.baseDelayMs * 2 ** (entry.attempts - 1)));
    entry.retryAt = now() + delay;
    entry.state = { status: 'waiting', retryAt: entry.retryAt, attempts: entry.attempts, exhausted: entry.attempts >= retry.maxAttempts };
    return structuredClone(entry.state);
  }
  async function run(entry: Entry, account: AccountContext): Promise<SubmissionState> {
    entry.attempts++;
    entry.state = { status: 'saving' };
    const changed = (): SubmissionState => {
      entry.reconcile = true;
      wait(entry);
      return { status: 'account_changed' };
    };
    try {
      let response: CompletionResponse | null = null;
      if (entry.reconcile) {
        const raw = await options.transport.reconcile(entry.request.idempotencyKey, { ...account });
        if (!sameAccount(options.account(), account)) return changed();
        response = raw === null ? null : parseCompletion(raw);
      }
      if (response === null) {
        if (!sameAccount(options.account(), account)) return changed();
        // Set before the request: even an exception can mean the server committed.
        entry.reconcile = true;
        response = parseCompletion(await options.transport.submit(parseActivity(entry.request), { ...account }));
        if (!sameAccount(options.account(), account)) return changed();
      }
      if (response.status === 'pending') return wait(entry, response.retryAfterMs);
      entry.state = { status: 'result', response };
      return structuredClone(entry.state);
    } catch (error) {
      if (!sameAccount(options.account(), account)) return changed();
      if (error instanceof TransportFailure && error.retryable) return wait(entry);
      // Unknown/invalid responses must not be interpreted as rewards or auto-retried.
      entry.state = { status: 'unavailable', message: 'Activity confirmation is unavailable.' };
      return structuredClone(entry.state);
    }
  }
  return {
    prepare(intent: ActivityIntent): ActivitySubmissionRequest {
      const account = options.account();
      if (!account || account.uid !== intent.actor?.uid) throw new Error('Sign in with the activity account.');
      // Validate before generating a key; duplicate callbacks must not generate new intents.
      const candidate = parseActivity({ ...intent, idempotencyKey: '00000000-0000-4000-8000-000000000000' });
      const priorKey = intents.get(identity(candidate));
      if (priorKey) {
        const prior = entries.get(priorKey)!;
        if (canonical({ ...candidate, idempotencyKey: priorKey }) !== canonical(prior.request)) throw new Error('Activity source already has different evidence.');
        return structuredClone(prior.request);
      }
      candidate.idempotencyKey = (options.key ?? (() => crypto.randomUUID()))();
      parseActivity(candidate);
      if (entries.has(candidate.idempotencyKey)) throw new Error('Idempotency key collision.');
      entries.set(candidate.idempotencyKey, { request: candidate, attempts: 0, retryAt: 0, reconcile: false, state: { status: 'waiting', attempts: 0, retryAt: 0, exhausted: false } });
      intents.set(identity(candidate), candidate.idempotencyKey);
      return structuredClone(candidate);
    },
    state(key: string): SubmissionState { return structuredClone(owned(key).state); },
    submit(key: string): Promise<SubmissionState> {
      const entry = owned(key);
      const account = { ...options.account()! };
      const flightKey = JSON.stringify([key, account.uid, account.revision]);
      const pending = inFlight.get(flightKey);
      if (pending) return pending;
      if (entry.state.status === 'result' || entry.state.status === 'unavailable' ||
          entry.attempts >= retry.maxAttempts || now() < entry.retryAt || entry.state.status === 'saving') return Promise.resolve(structuredClone(entry.state));
      const operation = run(entry, account).finally(() => inFlight.delete(flightKey));
      inFlight.set(flightKey, operation);
      return operation;
    },
  };
}

export type ProgressResult = { status: 'available'; snapshot: ProgressSnapshot } | { status: 'unavailable' } | { status: 'account_changed' };
export function createProgressReader(transport: ProgressTransport, account: () => AccountContext | null) {
  return {
    async read(query: ProgressQuery): Promise<ProgressResult> {
      const validated = parseProgressQuery(query);
      const current = account();
      if (!current) return { status: 'unavailable' };
      const captured = { ...current };
      try {
        const raw = await transport.read(validated, captured);
        if (!sameAccount(account(), captured)) return { status: 'account_changed' };
        if (raw === null) return { status: 'unavailable' };
        const snapshot = parseProgress(raw);
        if (snapshot.firebaseUid !== captured.uid) return { status: 'unavailable' };
        return { status: 'available', snapshot };
      } catch { return sameAccount(account(), captured) ? { status: 'unavailable' } : { status: 'account_changed' }; }
    },
  };
}
