import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseVerifier } from './auth';
import { createSourceAdapter, createSupabaseSourceStore, isAdapterApproved } from './adapters';
import { createXpRepository } from './repository';
import { createXpService } from './service';
import { XpError, parseReportQuery, type Category, type XpDiagnostic } from './contracts';
import type { CustomerXpSummary } from './summary';
import { phase2Features } from '../../src/lib/phase2Features';

/** Mountable Express router; disabled by default. No dependency on browser code. */
export function createSadhanaXpRouter(env: NodeJS.ProcessEnv = process.env) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!phase2Features.xp) {
      res.status(503).json({ code: 'XP_INTEGRATION_NOT_ENABLED' });
      return;
    }
    if (req.path === '/v1/diagnostic') {
      if (!['development', 'test'].includes(env.NODE_ENV ?? '') || env.SADHANA_XP_DIAGNOSTICS_ENABLED !== 'true') {
        res.status(404).json({ code: 'DIAGNOSTIC_NOT_AVAILABLE' });
        return;
      }
      next();
      return;
    }
    if (env.SADHANA_XP_API_ENABLED !== 'true') {
      res.status(503).json({ code: 'XP_INTEGRATION_NOT_ENABLED' });
      return;
    }
    next();
  });
  router.use(express.json({ limit: '8kb' }));
  const settings = () => {
    const url = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY, anon = env.SUPABASE_ANON_KEY;
    if (!url || !key || !anon || !url.startsWith('https://')) throw new XpError('XP_SERVER_NOT_CONFIGURED', 503);
    return { url, key, anon };
  };
  const service = () => {
    const { url, key, anon } = settings();
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    return createXpService({ verify: createSupabaseVerifier(url, anon), source: createSourceAdapter(createSupabaseSourceStore(db)), repository: createXpRepository(db) });
  };
  const route = (handler: (req: express.Request) => Promise<unknown>): express.RequestHandler => async (req, res) => {
    try { res.json(await handler(req)); }
    catch (e) { res.status(e instanceof XpError ? e.status : 503).json({ code: e instanceof XpError ? e.code : 'XP_SERVICE_UNAVAILABLE' }); }
  };
  // POST /v1/initialize — idempotent new-customer account creation.
  // Returns {status:'initialized'} or {status:'existing'}.
  // Returns 409 LEGACY_XP_REQUIRES_RECONCILIATION for customers with prior XP.
  router.post('/v1/initialize', route(async req => {
    const body = req.body ?? {};
    if (typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => k !== 'timezone')) throw new XpError('INVALID_REQUEST');
    const tz = typeof body.timezone === 'string' && body.timezone.length <= 100 ? body.timezone : 'UTC';
    const { url, key, anon } = settings();
    const principal = await createSupabaseVerifier(url, anon)(req.headers.authorization);
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await db.rpc('initialize_new_sadhana_xp_customer', { p_firebase_uid: principal.uid, p_timezone: tz });
    if (error) {
      if (error.message?.includes('LEGACY_XP_REQUIRES_RECONCILIATION')) throw new XpError('LEGACY_XP_REQUIRES_RECONCILIATION', 409);
      if (error.message?.includes('Invalid timezone')) throw new XpError('INVALID_TIMEZONE', 400);
      throw new XpError('XP_DATABASE_UNAVAILABLE', 503);
    }
    return { status: data as 'initialized' | 'existing' };
  }));
  router.post('/v1/completions', route(req => service().submit(req.headers.authorization, req.body)));
  router.get('/v1/summary', route(req => {
    if (Object.keys(req.query).length) throw new XpError('INVALID_REQUEST');
    return service().summary(req.headers.authorization);
  }));
  router.get('/v1/diagnostic', route(async req => {
    const xp = service();
    const summary = await xp.summary(req.headers.authorization) as CustomerXpSummary;
    const report = summary.available && summary.daily?.date
      ? await xp.report(req.headers.authorization, {
        from: summary.daily.date, through: summary.daily.date, page: 1,
      })
      : null;
    const recent = summary.available
      ? (summary.recent ?? []).filter(item => item.kind === 'award' && item.category !== null)
      : null;
    const deploymentApprovals = Object.fromEntries(
      (['meditation', 'japa', 'mantra', 'gratitude', 'scripture_reading'] as const)
        .map(category => [category, category !== 'scripture_reading' && isAdapterApproved(category)]),
    ) as Record<Category, boolean>;
    const accountMissing = summary.reason === 'Your saved XP history is awaiting reconciliation.';
    const result: XpDiagnostic = {
      authenticated: true,
      serverApiEnabled: env.SADHANA_XP_API_ENABLED === 'true',
      databaseAwardsFlag: 'not_exposed',
      deploymentApprovals,
      progressAccount: summary.available ? 'available' : accountMissing ? 'missing_or_unreconciled' : 'unknown',
      currentXp: summary.available ? summary.totalXp ?? null : null,
      totalXp: summary.available ? summary.totalXp ?? null : null,
      todayXp: report?.available ? report.todayXp ?? null : null,
      level: summary.available && summary.level
        ? { number: summary.level.number, name: summary.level.name }
        : null,
      recentConfirmedAwardCount: recent?.length ?? null,
      recentAwardWindow: 20,
      latestConfirmedAwardDate: recent?.[0]?.createdAt ?? null,
      finalizerResult: {
        status: 'not_run',
        reason: 'This diagnostic is read-only. Complete a real eligible test activity through its normal flow to verify the finalizer; no XP was awarded by this check.',
      },
    };
    return result;
  }));
  router.get('/v1/report', route(req => service().report(req.headers.authorization, parseReportQuery(req.query))));
  const adminRpc = async (req: express.Request, name: string, args: Record<string, unknown>) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) throw new XpError('ADMIN_AUTH_REQUIRED', 401);
    const { url, anon } = settings();
    // Forward real Supabase admin JWT: SQL auth.uid()/admin_actor enforces active roles.
    // Never use the service role to impersonate an administrator.
    const db = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
    if ((await db.auth.getUser(token)).error) throw new XpError('ADMIN_AUTH_INVALID', 401);
    const { data, error } = await db.rpc(name, args);
    if (error) throw new XpError(error.code === '42501' ? 'ADMIN_FORBIDDEN' : 'XP_DATABASE_UNAVAILABLE', error.code === '42501' ? 403 : 503);
    return data;
  };
  router.get('/v1/admin/customers/:uid', route(req => {
    const q = parseReportQuery(req.query);
    if (!req.params.uid || req.params.uid.length > 128) throw new XpError('INVALID_CUSTOMER');
    return adminRpc(req, 'admin_read_customer_sadhana_xp', { p_firebase_uid: req.params.uid, p_from: q.from, p_through: q.through, p_category: q.category ?? null, p_page: q.page });
  }));
  router.get('/v1/admin/analytics', route(req => {
    const q = parseReportQuery(req.query);
    return adminRpc(req, 'admin_sadhana_xp_analytics', { p_from: q.from, p_through: q.through, p_category: q.category ?? null, p_firebase_uid: null });
  }));
  router.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => { res.status(400).json({ code: 'INVALID_REQUEST' }); });
  return router;
}
