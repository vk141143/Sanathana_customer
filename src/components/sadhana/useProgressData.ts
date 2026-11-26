import { useCallback, useEffect, useState } from 'react';
import { getSessionToken } from '../../lib/auth';
import { customerXp, customerXpEnabled } from '../../services/customerXp';
import { dateInTimezone, isCalendarDate, shiftCalendarDate } from '../../services/sadhana/integration/timezone';
import type { CustomerXpSummary } from '../../../server/sadhanaXp/summary';
import type { XpReport } from '../../../server/sadhanaXp/contracts';
type LoadState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'unavailable'; message: string }
  | { status: 'error'; message: string };

const practiceNames: Record<string, string> = {
  meditation: 'Meditation',
  japa: 'Japa',
  mantra: 'Mantra',
  gratitude: 'Gratitude',
  scripture_reading: 'Scripture Reading',
};
const reportPageSize = 25;
const unavailable = <T,>(message: string): LoadState<T> => ({ status: 'unavailable', message });
const failed = <T,>(message: string): LoadState<T> => ({ status: 'error', message });

function requestFailureMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : '';
  if (/\(401\)/.test(message)) return 'Your sign-in has expired. Sign in again to view confirmed progress.';
  if (/\(403\)/.test(message)) return 'This account is not permitted to view the requested progress.';
  return fallback;
}

function isAward(row: NonNullable<XpReport['transactions']>[number]): boolean {
  return row.kind === 'award' && row.category !== null && Number.isSafeInteger(row.xp_amount);
}

function validateActivityBreakdown(report: XpReport): void {
  if (!Array.isArray(report.activityXp) || report.activityXp.some(item =>
    !item || !practiceNames[item.category] || !Number.isSafeInteger(item.xp) || item.xp < 0,
  ) || new Set(report.activityXp.map(item => item.category)).size !== report.activityXp.length) {
    throw new Error('The confirmed activity breakdown is incomplete.');
  }
}

function validatePeriodReport(report: XpReport, from: string, through: string): void {
  validateActivityBreakdown(report);
  if (!Array.isArray(report.daily) ||
      report.daily.some(day => !isCalendarDate(day.local_date) ||
        day.local_date < from || day.local_date > through ||
        !Number.isInteger(day.completion) || day.completion < 0 || day.completion > 100 ||
        ['meditation', 'japa', 'mantra', 'gratitude', 'scripture_reading'].some(key => typeof day[key as keyof typeof day] !== 'boolean'))) {
    throw new Error('The confirmed period history response is incomplete.');
  }
}

export function useProgressData(enabled = true, selectedMonth?: string) {
  const [uid, setUid] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [summary, setSummary] = useState<LoadState<CustomerXpSummary>>({ status: 'loading' });
  const [today, setToday] = useState<LoadState<XpReport>>({ status: 'loading' });
  const [week, setWeek] = useState<LoadState<XpReport>>({ status: 'loading' });
  const [distribution, setDistribution] = useState<LoadState<XpReport>>({ status: 'loading' });
  const [currentDate, setCurrentDate] = useState<string | null>(null);

  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    // Derive uid from session token presence; actual uid comes from the user prop via context
    setUid(getSessionToken() ? 'session' : null);
    const onStorage = () => setUid(getSessionToken() ? 'session' : null);
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    let active = true;
    const message = !customerXpEnabled
      ? 'Confirmed customer XP is not enabled for this deployment.'
      : uid ? 'Confirmed progress is temporarily unavailable.' : 'Sign in to view confirmed progress.';
    setSummary(enabled && uid && customerXpEnabled ? { status: 'loading' } : unavailable(message));
    setToday(enabled && uid && customerXpEnabled ? { status: 'loading' } : unavailable(message));
    setWeek(enabled && uid && customerXpEnabled ? { status: 'loading' } : unavailable(message));
    setDistribution(enabled && uid && customerXpEnabled ? { status: 'loading' } : unavailable(message));
    setCurrentDate(null);
    if (!enabled || !uid || !customerXpEnabled) return () => { active = false; };

    const runReport = async (
      from: string,
      through: string,
      setter: (value: LoadState<XpReport>) => void,
      loadAllTransactions = false,
      totalField?: 'todayXp' | 'weekXp' | 'monthXp',
    ) => {
      try {
        const report = await customerXp.customerReport({ from, through, page: 1 });
        if (!report.available) {
          if (active) setter(unavailable(report.reason || 'Confirmed activity data is not available.'));
          return;
        }
        validateActivityBreakdown(report);
        if (loadAllTransactions) {
          if (!Number.isSafeInteger(report.transactionCount) || !report.transactions) {
            throw new Error('The confirmed period history response is incomplete.');
          }
          const pageCount = Math.ceil(report.transactionCount / reportPageSize);
          if (pageCount > 100) throw new Error('This confirmed activity period is too large to load completely.');
          const pages = await Promise.all(Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) =>
            customerXp.customerReport({ from, through, page: index + 2 }),
          ));
          if (pages.some(page => !page.available || !page.transactions)) {
            throw new Error('The confirmed period history could not be fully loaded.');
          }
          const transactions = [...report.transactions, ...pages.flatMap(page => page.transactions ?? [])];
          if (transactions.length !== report.transactionCount) {
            throw new Error('The confirmed period history response did not include every record.');
          }
          const completeReport = { ...report, transactions };
          validatePeriodReport(completeReport, from, through);
          const awardedTotal = transactions.filter(isAward).reduce((sum, item) => sum + item.xp_amount, 0);
          const confirmedTotal = totalField ? completeReport[totalField] : undefined;
          if (!Number.isSafeInteger(awardedTotal) || !Number.isSafeInteger(confirmedTotal) || awardedTotal !== confirmedTotal) {
            throw new Error('The confirmed period XP total does not match its ledger records.');
          }
          if (transactions.some(item =>
            !item.id || !['award', 'opening', 'adjustment'].includes(item.kind) ||
            !isCalendarDate(item.local_date) || item.local_date < from || item.local_date > through ||
            !Number.isSafeInteger(item.xp_amount) ||
            item.kind === 'award' && (item.category === null || !practiceNames[item.category]),
          )) throw new Error('The confirmed period transaction history is inconsistent.');
          if (active) setter({ status: 'ready', data: completeReport });
          return;
        }
        if (active) setter({ status: 'ready', data: report });
      } catch (error) {
        const detail = error instanceof Error && /^(The confirmed|This confirmed)/.test(error.message)
          ? error.message
          : requestFailureMessage(error, 'This confirmed activity section could not be loaded. Retry to try again.');
        if (active) setter(failed(detail));
      }
    };

    void (async () => {
      try {
        const result = await customerXp.summary();
        if (!active) return;
        if (!result.available) {
          setSummary(unavailable(result.reason || 'Your confirmed XP history is not available yet.'));
          setToday(unavailable(result.reason || 'Daily practice confirmation is not available.'));
          setWeek(unavailable(result.reason || 'Weekly activity data is not available yet.'));
          setDistribution(unavailable(result.reason || 'Practice distribution is not available yet.'));
          return;
        }
        setSummary({ status: 'ready', data: result });
        if (!result.asOf || !result.timezone) {
          const reason = 'The confirmed summary did not include its practice date and timezone.';
          setToday(unavailable(reason));
          setWeek(unavailable(reason));
          setDistribution(unavailable(reason));
          return;
        }
        const currentDate = dateInTimezone(result.asOf, result.timezone);
        const day = new Date(`${currentDate}T12:00:00Z`).getUTCDay();
        const mondayOffset = day === 0 ? -6 : 1 - day;
        const monday = shiftCalendarDate(currentDate, mondayOffset);
        setCurrentDate(currentDate);
        const monthStart = `${selectedMonth ?? currentDate.slice(0, 7)}-01`;
        const monthEnd = shiftCalendarDate(`${selectedMonth ?? currentDate.slice(0, 7)}-01`, 32).slice(0, 7) + '-01';
        const through = selectedMonth && selectedMonth < currentDate.slice(0, 7) ? shiftCalendarDate(monthEnd, -1) : currentDate;
        void runReport(currentDate, currentDate, setToday, true, 'todayXp');
        void runReport(monday, currentDate, setWeek, true, 'weekXp');
        void runReport(monthStart, through, setDistribution, true, 'monthXp');
      } catch (error) {
        if (!active) return;
        setSummary(failed(requestFailureMessage(error, 'Your confirmed XP summary could not be loaded. Retry to try again.')));
        setToday(unavailable('Daily practice details require the confirmed account date and timezone.'));
        setWeek(unavailable('Weekly activity data requires the confirmed account date and timezone.'));
        setDistribution(unavailable('Practice distribution requires the confirmed account date and timezone.'));
      }
    })();

    return () => { active = false; };
  }, [uid, revision, enabled, selectedMonth]);

  useEffect(() => {
    const refreshVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('focus', refresh);
    window.addEventListener('customer-xp-progress', refresh);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('customer-xp-progress', refresh);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [refresh]);

  return { summary, today, week, distribution, currentDate, refresh };
}
