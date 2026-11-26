import type { AccountContext, AchievementUnlock, ActivitySubmissionRequest, CompletionSource, ProgressQuery, ProgressSnapshot, SadhanaGateway, SubmissionState } from './contracts';
import { createActivityService, createProgressReader } from './service';
import { parseIntent, parsePresentationAcknowledgement, parsePresentationIds, parseProgress, parseSource } from './validators';

export interface ClientState {
  status: 'blocked' | 'signed_out' | 'loading' | 'ready' | 'unavailable';
  snapshot: ProgressSnapshot | null;
  submissions: Record<string, SubmissionState>;
  presentations: AchievementUnlock[];
  presentationError: string | null;
}
export const sourceKey = (source: Pick<CompletionSource, 'kind' | 'id'>) => `${source.kind}:${source.id}`;
const unavailable = (): SubmissionState => ({ status: 'unavailable', message: 'XP confirmation is not available yet. Your saved practice is unchanged.' });

/** No production gateway is supplied until the live database contract is verified. */
export function createSadhanaClient(gateway: SadhanaGateway | null) {
  let account: AccountContext | null = null, epoch = 0, readSequence = 0;
  let state: ClientState = { status: gateway ? 'signed_out' : 'blocked', snapshot: null, submissions: {}, presentations: [], presentationError: null };
  const listeners = new Set<() => void>();
  const intents = new Map<string, ActivitySubmissionRequest>();
  const sources = new Map<string, CompletionSource>();
  const flights = new Map<string, Promise<SubmissionState>>();
  const acknowledged = new Set<string>();
  const activity = gateway ? createActivityService({ transport: gateway, account: () => account }) : null;
  const reader = gateway ? createProgressReader(gateway, () => account) : null;
  const emit = (patch: Partial<ClientState>) => { state = { ...state, ...patch }; listeners.forEach(listener => listener()); };
  const current = (captured: AccountContext) => account?.uid === captured.uid && account.revision === captured.revision;
  const updateSource = (key: string, result: SubmissionState) => emit({ submissions: { ...state.submissions, [key]: result } });
  async function refresh() {
    if (!gateway || !account) return;
    const captured = { ...account }, sequence = ++readSequence;
    emit({ status: 'loading' });
    try {
      const raw = await gateway.overview(captured);
      if (!current(captured) || sequence !== readSequence) return;
        if (raw === null) { emit({ status: 'unavailable', snapshot: null, presentations: [] }); return; }
      const snapshot = parseProgress(raw);
      if (snapshot.firebaseUid !== captured.uid) throw new Error('Owner mismatch.');
      emit({ status: 'ready', snapshot });
      try {
        const ids = parsePresentationIds(await gateway.pendingPresentations(captured));
        if (!current(captured) || sequence !== readSequence) return;
        if (ids.some(id => !snapshot.achievements.some(item => item.id === id))) throw new Error('Unknown unlock.');
        emit({ presentations: snapshot.achievements.filter(item => ids.includes(item.id) && !acknowledged.has(`${captured.uid}:${item.id}`))
          .sort((a, b) => a.unlockedAt.localeCompare(b.unlockedAt) || a.id.localeCompare(b.id)), presentationError: null });
      } catch { if (current(captured) && sequence === readSequence) emit({ presentationError: 'Achievement presentation history could not be loaded.' }); }
    } catch { if (current(captured) && sequence === readSequence) emit({ status: 'unavailable', snapshot: null, presentations: [] }); }
  }
  async function complete(raw: CompletionSource, ownerUid: string): Promise<SubmissionState> {
    const source = parseSource(raw), key = sourceKey(source);
    if (!gateway || !activity) { updateSource(key, unavailable()); return unavailable(); }
    if (!account || account.uid !== ownerUid) return { status: 'account_changed' };
    const captured = { ...account };
    const scopedKey = `${captured.uid}:${key}`, flightKey = `${captured.revision}:${scopedKey}`;
    const oldSource = sources.get(scopedKey);
    if (oldSource && JSON.stringify(oldSource) !== JSON.stringify(source)) return { status: 'unavailable', message: 'This saved source has different completion evidence. Reload its history.' };
    const existing = flights.get(flightKey);
    if (existing) return existing;
    sources.set(scopedKey, source);
    updateSource(key, { status: 'saving' });
    const operation = (async (): Promise<SubmissionState> => {
      try {
        let request = intents.get(scopedKey);
        if (!request) {
          const intent = parseIntent(await gateway.prepareSource(source, captured));
          if (!current(captured)) return { status: 'account_changed' };
          if (intent.actor.uid !== captured.uid || intent.sourceKind !== source.kind || intent.sourceSessionId !== source.id || intent.category !== source.category) throw new Error('Resolved source mismatch.');
          if (intent.category === 'scripture_reading' && JSON.stringify(intent.evidence.completedUnits) !== JSON.stringify(source.readingUnits)) throw new Error('Reading evidence mismatch.');
          request = activity.prepare(intent);
          intents.set(scopedKey, request);
        }
        if (!current(captured)) return { status: 'account_changed' };
        const result = await activity.submit(request.idempotencyKey);
        if (!current(captured)) return { status: 'account_changed' };
        updateSource(key, result);
        if (result.status === 'result' && result.response.status === 'confirmed') void refresh();
        return result;
      } catch {
        if (!current(captured)) return { status: 'account_changed' };
        const result = unavailable(); updateSource(key, result); return result;
      }
    })().finally(() => flights.delete(flightKey));
    flights.set(flightKey, operation);
    return operation;
  }
  return {
    configured: !!gateway,
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    setAccount(uid: string | null) {
      account = uid ? { uid, revision: String(++epoch) } : null;
      if (!uid) ++epoch;
      ++readSequence;
      emit({ status: gateway ? uid ? 'loading' : 'signed_out' : 'blocked', snapshot: null, submissions: {}, presentations: [], presentationError: null });
      void refresh();
    },
    refresh, complete,
    retry(source: CompletionSource, uid: string) { return complete(source, uid); },
    readPeriod(query: ProgressQuery) { return reader ? reader.read(query) : Promise.resolve({ status: 'unavailable' as const }); },
    async acknowledge(id: string): Promise<boolean> {
      if (!gateway || !account || !state.presentations.some(item => item.id === id)) return false;
      const captured = { ...account };
      try {
        parsePresentationAcknowledgement(await gateway.acknowledgePresentation(id, captured), id);
        if (!current(captured)) return false;
        acknowledged.add(`${captured.uid}:${id}`);
        emit({ presentations: state.presentations.filter(item => item.id !== id), presentationError: null });
        return true;
      } catch { if (current(captured)) emit({ presentationError: 'Could not save your acknowledgement. Please retry.' }); return false; }
    },
  };
}
export type SadhanaClient = ReturnType<typeof createSadhanaClient>;
