import { XpError, parseSubmission, type Evidence, type Principal, type ReportQuery, type XpReport } from './contracts';
import type { CustomerXpSummary } from './summary';
export interface XpRepository {
  finalize(evidence: Evidence, key: string): Promise<Record<string, unknown>>;
  summary(uid: string): Promise<CustomerXpSummary>;
  report(uid: string, query: ReportQuery): Promise<XpReport>;
}
export function createXpService(deps: {
  verify(authorization: string | undefined): Promise<Principal>;
  source(uid: string, request: ReturnType<typeof parseSubmission>): Promise<Evidence>;
  repository: XpRepository;
}) {
  return {
    async submit(authorization: string | undefined, raw: unknown) {
      const principal = await deps.verify(authorization), request = parseSubmission(raw);
      const evidence = await deps.source(principal.uid, request);
      if (evidence.uid !== principal.uid || evidence.sourceId !== request.sourceId || evidence.category !== request.category) throw new XpError('SOURCE_NOT_FOUND', 404);
      // One database transaction owns evidence, ledger, balance and projections.
      // A lost response remains an error; the caller retries the same source/key.
      return deps.repository.finalize(evidence, request.idempotencyKey);
    },
    async summary(authorization: string | undefined) {
      const principal = await deps.verify(authorization);
      return deps.repository.summary(principal.uid);
    },
    async report(authorization: string | undefined, query: ReportQuery) {
      const principal = await deps.verify(authorization);
      return deps.repository.report(principal.uid, query);
    },
  };
}
