import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import {
  ArrowLeft, Award, BookOpen, Check, CircleHelp, Flame, Flower2, Heart,
  RefreshCw, Sparkles,
} from 'lucide-react';
import { customerXp, customerXpEnabled } from '../../services/customerXp';
import {
  DAILY_COMPLETION_THRESHOLD, MANTRA_MIN_LISTEN_RATIO, PRACTICE_WEIGHTS,
} from '../../services/sadhana/progressConfig';
import { dateInTimezone, isCalendarDate, shiftCalendarDate } from '../../services/sadhana/integration/timezone';
import type { CustomerXpSummary } from '../../../server/sadhanaXp/summary';
import type { XpReport } from '../../../server/sadhanaXp/contracts';
import './progress-dashboard.css';
import { SpiritualProgressDashboard } from './SpiritualProgressDashboard';

type LoadState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'unavailable'; message: string }
  | { status: 'error'; message: string };

type Practice = 'meditation' | 'japa' | 'mantra' | 'gratitude';
const practices: Array<{ key: Practice; name: string; Icon: typeof Flower2 }> = [
  { key: 'meditation', name: 'Meditation', Icon: Flower2 },
  { key: 'japa', name: 'Japa', Icon: Sparkles },
  { key: 'mantra', name: 'Mantra', Icon: Flame },
  { key: 'gratitude', name: 'Gratitude', Icon: Heart },
];
const practiceNames: Record<string, string> = {
  meditation: 'Meditation',
  japa: 'Japa',
  mantra: 'Mantra',
  gratitude: 'Gratitude',
  scripture_reading: 'Scripture Reading',
};
const weekDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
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

function useProgressData() {
  const [uid, setUid] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [summary, setSummary] = useState<LoadState<CustomerXpSummary>>({ status: 'loading' });
  const [today, setToday] = useState<LoadState<XpReport>>({ status: 'loading' });
  const [week, setWeek] = useState<LoadState<XpReport>>({ status: 'loading' });
  const [distribution, setDistribution] = useState<LoadState<XpReport>>({ status: 'loading' });
  const [currentDate, setCurrentDate] = useState<string | null>(null);

  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      queueMicrotask(() => { if (active) setUid(session?.user.id ?? null); });
    });
    void supabase.auth.getSession().then(({ data, error }) => {
      if (active) setUid(error ? null : data.session?.user.id ?? null);
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    let active = true;
    const message = !customerXpEnabled
      ? 'Confirmed customer XP is not enabled for this deployment.'
      : uid ? 'Confirmed progress is temporarily unavailable.' : 'Sign in to view confirmed progress.';
    setSummary(uid && customerXpEnabled ? { status: 'loading' } : unavailable(message));
    setToday(uid && customerXpEnabled ? { status: 'loading' } : unavailable(message));
    setWeek(uid && customerXpEnabled ? { status: 'loading' } : unavailable(message));
    setDistribution(uid && customerXpEnabled ? { status: 'loading' } : unavailable(message));
    setCurrentDate(null);
    if (!uid || !customerXpEnabled) return () => { active = false; };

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
        const monthStart = `${currentDate.slice(0, 7)}-01`;
        void runReport(currentDate, currentDate, setToday, true, 'todayXp');
        void runReport(monday, currentDate, setWeek, true, 'weekXp');
        void runReport(monthStart, currentDate, setDistribution, true, 'monthXp');
      } catch (error) {
        if (!active) return;
        setSummary(failed(requestFailureMessage(error, 'Your confirmed XP summary could not be loaded. Retry to try again.')));
        setToday(unavailable('Daily practice details require the confirmed account date and timezone.'));
        setWeek(unavailable('Weekly activity data requires the confirmed account date and timezone.'));
        setDistribution(unavailable('Practice distribution requires the confirmed account date and timezone.'));
      }
    })();

    return () => { active = false; };
  }, [uid, revision]);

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

function SectionState({ state, onRetry }: { state: LoadState<unknown>; onRetry: () => void }) {
  if (state.status === 'ready') return null;
  return <div className={`progress-state progress-state-${state.status}`} role={state.status === 'error' ? 'alert' : 'status'}>
    {state.status === 'loading' ? <><span className="progress-spinner" aria-hidden="true"/><span>Gathering confirmed progress…</span></>
      : <><span>{state.message}</span>{state.status === 'error' && <button type="button" onClick={onRetry}><RefreshCw size={14}/> Retry</button>}</>}
  </div>;
}

export function ProgressHeader({ onBack }: { onBack: () => void }) {
  return <header className="progress-header">
    <button className="progress-back" type="button" onClick={onBack} aria-label="Back to Sadhana"><ArrowLeft size={19}/></button>
    <div><span className="sadhana-eyebrow">YOUR SPIRITUAL JOURNEY</span><h1>My Progress</h1><p>Your Sadhana Journey</p></div>
    <details className="progress-help"><summary aria-label="How XP and levels work"><CircleHelp size={20}/></summary><p>XP, levels, streaks and activity awards are read from Harived's verified progress service. This page never calculates or awards XP.</p></details>
  </header>;
}

export function XPLevelCard({ state, onRetry }: { state: LoadState<CustomerXpSummary>; onRetry: () => void }) {
  const data = state.status === 'ready' ? state.data : null;
  const level = data?.level;
  return <section className="progress-xp-card sadhana-panel" aria-labelledby="progress-xp-title">
    <div className="progress-xp-orb" aria-hidden="true"><Flower2 size={30}/></div>
    <div className="progress-xp-main">
      <span className="sadhana-eyebrow">LEVEL {level?.number ?? '—'}</span>
      <h2 id="progress-xp-title">{level?.name ?? 'Your path awaits'}</h2>
      <div className="progress-xp-total">{data?.totalXp !== undefined ? data.totalXp.toLocaleString() : '—'} <span>XP</span></div>
      {level ? <>
        <div className="progress-xp-track"><progress aria-label="Progress toward the next level" max={100} value={level.progressPercent}/></div>
        <div className="progress-xp-foot">
          <span>{level.nextName ? `${level.remainingXp.toLocaleString()} XP remaining` : 'Highest configured level reached'}</span>
          <span>{level.nextName ? `Next · ${level.nextName}` : 'Journey continues'}</span>
        </div>
      </> : state.status === 'ready'
        ? <p className="progress-state" role="status">Level details are not included in the confirmed XP summary.</p>
        : <SectionState state={state} onRetry={onRetry}/>}
    </div>
    <div className="progress-xp-glow" aria-hidden="true"/>
  </section>;
}

export function StreakStats({ state, onRetry }: { state: LoadState<CustomerXpSummary>; onRetry: () => void }) {
  const data = state.status === 'ready' ? state.data : null;
  const dailyStreak = data?.streaks?.find(item => item.category === 'sadhana');
  const stats = [
    { label: 'Current streak', value: dailyStreak ? `${dailyStreak.current} days` : '—', Icon: Flame },
    { label: 'Longest streak', value: dailyStreak ? `${dailyStreak.longest} days` : '—', Icon: Sparkles },
    { label: 'Total XP earned', value: data?.totalXp !== undefined ? data.totalXp.toLocaleString() : '—', Icon: Award },
    { label: "Today's completion", value: data?.daily ? `${data.daily.completionPercent}%` : '—', Icon: Check },
  ];
  return <section className="progress-section" aria-labelledby="progress-stats-title">
    <div className="progress-section-heading"><div><span className="sadhana-eyebrow">STEADY DEVOTION</span><h2 id="progress-stats-title">Your rhythm</h2></div></div>
    <div className="progress-stats-grid">{stats.map(({ label, value, Icon }) => <article className="progress-stat sadhana-panel" key={label}>
      <span className="progress-stat-icon"><Icon size={17}/></span><span className="progress-stat-label">{label}</span><strong>{value}</strong>
    </article>)}</div>
    {state.status !== 'ready' && <SectionState state={state} onRetry={onRetry}/>}
    {state.status === 'ready' && !dailyStreak && <p className="sadhana-footnote">The confirmed Sadhana streak is not available in the summary.</p>}
  </section>;
}

export function TodaysSadhana({ summary, report, onRetry }: {
  summary: LoadState<CustomerXpSummary>;
  report: LoadState<XpReport>;
  onRetry: () => void;
}) {
  const daily = summary.status === 'ready' ? summary.data.daily : undefined;
  const xpByPractice = report.status === 'ready' ? report.data.activityXp : undefined;
  const todayXp = report.status === 'ready' ? report.data.todayXp : undefined;
  return <section className="progress-section" aria-labelledby="progress-today-title">
    <div className="progress-section-heading"><div><span className="sadhana-eyebrow">35 · 35 · 20 · 10</span><h2 id="progress-today-title">Today's Sadhana</h2></div>
      {daily && <span className="progress-completion-pill">{daily.completionPercent}% complete{todayXp !== undefined ? ` · ${todayXp.toLocaleString()} XP` : ''}</span>}
    </div>
    <div className="progress-practice-grid">{practices.map(({ key, name, Icon }) => {
      const complete = daily?.[key];
      const xp = xpByPractice?.find(item => item.category === key)?.xp;
      const weight = PRACTICE_WEIGHTS[key];
      return <article className={`progress-practice sadhana-panel ${complete ? 'is-complete' : ''}`} key={key}>
        <div className="progress-practice-top"><span className="progress-practice-icon"><Icon size={19}/></span><span className="progress-practice-weight">{Math.round(weight * 100)}% weight</span></div>
        <h3>{name}</h3>
        <p className="progress-practice-status">{complete === undefined ? 'Status unavailable' : complete ? 'Complete today' : 'Not yet confirmed'}</p>
        <progress aria-label={`${name} completion status`} max={100} value={complete ? 100 : 0}/>
        <span className="progress-practice-xp">{xp === undefined ? 'XP unavailable' : `${xp.toLocaleString()} XP confirmed today`}</span>
      </article>;
    })}</div>
    {summary.status !== 'ready' && <SectionState state={summary} onRetry={onRetry}/>}
    {report.status !== 'ready' && <SectionState state={report} onRetry={onRetry}/>}
    {summary.status === 'ready' && !daily && <p className="sadhana-footnote">Today's practice summary is not included in the confirmed response.</p>}
    {report.status === 'ready' && !xpByPractice && <p className="sadhana-footnote">Practice-level XP totals are not included in the confirmed report.</p>}
    {daily && <p className="sadhana-footnote">The {Math.round(DAILY_COMPLETION_THRESHOLD * 100)}% daily threshold and {Math.round(MANTRA_MIN_LISTEN_RATIO * 100)}% Mantra listening rule are enforced by the verified progress service.</p>}
  </section>;
}

export function WeeklyProgressChart({ state, currentDate, onRetry }: {
  state: LoadState<XpReport>;
  currentDate: string | null;
  onRetry: () => void;
}) {
  const chart = useMemo(() => {
    if (state.status !== 'ready' || !state.data.daily || !state.data.transactions || !currentDate) return null;
    const days = new Map(state.data.daily.map(day => [day.local_date, day]));
    const xpByDay = new Map<string, number>();
    for (const transaction of state.data.transactions) {
      if (!isAward(transaction)) continue;
      xpByDay.set(transaction.local_date, (xpByDay.get(transaction.local_date) ?? 0) + transaction.xp_amount);
    }
    const activeAwards = state.data.transactions.filter(isAward);
    const activityExists = activeAwards.length > 0 || state.data.daily.some(day =>
      day.meditation || day.japa || day.mantra || day.gratitude,
    );
    const weekday = new Date(`${currentDate}T12:00:00Z`).getUTCDay();
    const weekStart = shiftCalendarDate(currentDate, weekday === 0 ? -6 : 1 - weekday);
    return { days, xpByDay, activeAwards, activityExists, weekStart, currentDate };
  }, [state, currentDate]);
  return <section className="progress-section progress-chart-section" aria-labelledby="progress-week-title">
    <div className="progress-section-heading"><div><span className="sadhana-eyebrow">MONDAY — SUNDAY</span><h2 id="progress-week-title">Weekly progress</h2></div>
      {state.status === 'ready' && state.data.weekXp !== undefined && <span className="progress-completion-pill">{state.data.weekXp.toLocaleString()} XP this week</span>}
    </div>
    {chart?.activityExists ? <div className="progress-week-chart" role="img" aria-label="Daily confirmed XP and activity indicators from Monday through Sunday">
      {weekDays.map((name, index) => {
        const dayDate = shiftCalendarDate(chart.weekStart, index);
        const day = chart.days.get(dayDate);
        const future = dayDate > chart.currentDate;
        const value = future ? null : chart.xpByDay.get(dayDate) ?? 0;
        const max = Math.max(1, ...chart.xpByDay.values());
        const active = day ? day.meditation || day.japa || day.mantra || day.gratitude : false;
        return <div className={`progress-week-day ${future ? 'is-future' : ''}`} key={name} title={`${name} ${dayDate}: ${future ? 'upcoming' : `${value} confirmed XP`}`}>
          <strong>{value === null ? '—' : value.toLocaleString()}</strong><span className="progress-week-bar"><i style={{ height: `${value ? Math.max(5, value / max * 100) : 0}%` }}/></span>
          <span className={`progress-week-activity ${active ? 'is-active' : ''}`} aria-hidden="true">{future ? '—' : active ? '✦' : '·'}</span>
          <span className="progress-week-label"><span aria-label={name}>{name.slice(0, 3)}</span></span>
        </div>;
      })}
    </div> : state.status === 'ready' && chart && !chart.activityExists
      ? <ProgressEmptyState title="No weekly activity data yet" text="Confirmed practice and XP activity will appear here as your journey unfolds."/>
      : state.status === 'ready'
        ? <ProgressEmptyState title="Weekly activity data is unavailable" text="The confirmed report did not include complete daily history."/>
        : <SectionState state={state} onRetry={onRetry}/>}
    {chart?.activityExists && <p className="sadhana-footnote">Daily bars show ledger-awarded XP. Activity markers reflect persisted daily practice records.</p>}
  </section>;
}

export function PracticeDistributionChart({ state, onRetry }: { state: LoadState<XpReport>; onRetry: () => void }) {
  const values = state.status === 'ready' ? practices.map(practice => ({
    ...practice,
    xp: state.data.activityXp?.find(item => item.category === practice.key)?.xp,
  })) : [];
  const total = values.reduce((sum, item) => sum + (item.xp ?? 0), 0);
  const completeBreakdown = values.every(item => item.xp !== undefined);
  return <section className="progress-section progress-chart-section" aria-labelledby="progress-distribution-title">
    <div className="progress-section-heading"><div><span className="sadhana-eyebrow">MONTH TO DATE</span><h2 id="progress-distribution-title">Practice distribution</h2></div>
      {state.status === 'ready' && state.data.monthXp !== undefined && <span className="progress-completion-pill">{state.data.monthXp.toLocaleString()} XP</span>}
    </div>
    {state.status !== 'ready' ? <SectionState state={state} onRetry={onRetry}/> : !completeBreakdown
      ? <ProgressEmptyState title="Practice distribution is unavailable" text="The confirmed report did not include complete practice totals."/>
      : total > 0 ? <div className="progress-distribution">
      {values.map(({ key, name, Icon, xp }) => {
        const percent = xp === undefined ? null : Math.round(xp / total * 100);
        return <div className="progress-distribution-row" key={key}>
          <span className="progress-distribution-icon"><Icon size={16}/></span><span className="progress-distribution-name">{name}</span>
          <span className="progress-distribution-track"><i style={{ width: `${percent ?? 0}%` }}/></span>
          <strong>{percent === null ? '—' : `${percent}%`}</strong>
        </div>;
      })}
      <p className="sadhana-footnote">Share of confirmed XP awards by practice. Activity counts are not exposed by the customer report.</p>
    </div> : <ProgressEmptyState title="Your practice distribution will appear here" text="There are no confirmed XP awards in this period yet."/>}
  </section>;
}

export function AchievementSection({ summary, report, onRetry }: {
  summary: LoadState<CustomerXpSummary>;
  report: LoadState<XpReport>;
  onRetry: () => void;
}) {
  const items = report.status === 'ready' ? report.data.achievements ?? [] : [];
  const fallbacks = summary.status === 'ready' ? summary.data.achievements ?? [] : [];
  return <section className="progress-section" aria-labelledby="progress-achievements-title">
    <div className="progress-section-heading"><div><span className="sadhana-eyebrow">MILESTONES OF DEVOTION</span><h2 id="progress-achievements-title">Achievements</h2></div></div>
    {report.status === 'ready' && items.length > 0 ? <div className="progress-achievement-grid">{items.map(item => <article className="progress-achievement sadhana-panel" key={item.id}>
      <span className="progress-achievement-icon"><Award size={21}/></span><span className="progress-unlocked">Unlocked</span>
      <h3>{item.definition.name || 'Achievement'}</h3><p>{item.definition.description || 'A milestone recorded by your confirmed Sadhana journey.'}</p>
      <small>{new Date(item.created_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}</small>
    </article>)}</div> : fallbacks.length > 0 ? <div className="progress-achievement-grid">{fallbacks.map(item => <article className="progress-achievement sadhana-panel" key={item.id}>
      <span className="progress-achievement-icon"><Award size={21}/></span><span className="progress-unlocked">Unlocked</span><h3>{item.name}</h3>
      <small>{item.unlockedAt ? new Date(item.unlockedAt).toLocaleDateString(undefined, { dateStyle: 'medium', ...(summary.status === 'ready' && summary.data.timezone ? { timeZone: summary.data.timezone } : {}) }) : 'Recorded'}</small>
    </article>)}</div> : report.status === 'ready' && summary.status === 'ready' ? <ProgressEmptyState title="Your first milestone is ahead" text="Server-confirmed achievements will appear here when unlocked."/> : <SectionState state={report.status !== 'ready' ? report : summary} onRetry={onRetry}/>}
    <p className="sadhana-footnote">Only server-confirmed unlocks are shown. Locked achievement definitions and progress are not exposed by the customer XP API.</p>
  </section>;
}

export function RecentActivity({ state, onRetry }: { state: LoadState<CustomerXpSummary>; onRetry: () => void }) {
  const timezone = state.status === 'ready' ? state.data.timezone : undefined;
  const rows = state.status === 'ready' ? (state.data.recent ?? []).filter(row =>
    row.kind === 'award' && row.category !== null && practiceNames[row.category] !== undefined,
  ) : [];
  return <section className="progress-section" aria-labelledby="progress-recent-title">
    <div className="progress-section-heading"><div><span className="sadhana-eyebrow">RECENTLY RECORDED</span><h2 id="progress-recent-title">Recent activity</h2></div></div>
    {state.status !== 'ready' ? <SectionState state={state} onRetry={onRetry}/> : rows.length ? <>
      <ul className="progress-activity-list">{rows.slice(0, 10).map(item => <li key={item.id}>
      <span className="progress-activity-icon"><BookOpen size={16}/></span>
      <span className="progress-activity-copy"><strong>{practiceNames[item.category!]}</strong><time dateTime={item.createdAt}>{formatActivityDate(item.createdAt, timezone)}</time></span>
      <strong className="progress-activity-xp">+{item.xp.toLocaleString()} XP</strong>
    </li>)}</ul>
      <p className="sadhana-footnote">The customer XP report does not include practice duration or repetition counts.</p>
    </> : state.data.recent === undefined
      ? <ProgressEmptyState title="Recent activity is unavailable" text="The confirmed summary did not include recent XP transactions."/>
      : <ProgressEmptyState title="Your Sadhana journey starts here" text="Complete your first practice to see your activity."/>}
  </section>;
}

function formatActivityDate(value: string, timezone?: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Date unavailable';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(date);
  } catch {
    return 'Date unavailable';
  }
}

export function ProgressEmptyState({ title, text }: { title: string; text: string }) {
  return <div className="progress-empty"><span aria-hidden="true"><Flower2 size={21}/></span><strong>{title}</strong><p>{text}</p></div>;
}

export function ProgressDashboard({
  onBack,
  period = 'daily',
  analytics: _analytics,
}: {
  onBack: () => void;
  period?: 'daily' | 'weekly' | 'monthly';
  analytics?: React.ReactNode;
}) {
  return <SpiritualProgressDashboard onBack={onBack} initialPeriod={period}/>;
}
