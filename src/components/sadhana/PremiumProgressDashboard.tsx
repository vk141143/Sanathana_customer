import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  BookOpen, Flame, Flower2, Heart, Sparkles,
} from 'lucide-react';
import type { CustomerXpSummary } from '../../../server/sadhanaXp/summary';
import type { XpDiagnostic, XpReport } from '../../../server/sadhanaXp/contracts';
import { customerXp, customerXpEnabled } from '../../services/customerXp';
import { useProgressData } from './useProgressData';
import { buildMonthCalendar } from './dashboard';
import { shiftCalendarDate } from '../../services/sadhana/integration/timezone';
import './premium-progress-dashboard.css';

type Period = 'daily' | 'weekly' | 'monthly';
type PeriodReport = ReturnType<typeof useProgressData>['today'];
type SummaryState = ReturnType<typeof useProgressData>['summary'];
type ConfirmedDay = NonNullable<XpReport['daily']>[number];

const weightedPractices = [
  { key: 'meditation', label: 'Meditation', Icon: Flower2 },
  { key: 'japa', label: 'Japa', Icon: Sparkles },
  { key: 'mantra', label: 'Mantra', Icon: Flame },
  { key: 'gratitude', label: 'Gratitude', Icon: Heart },
] as const;
const readingPractice = { key: 'scripture_reading', label: 'Scripture Reading', Icon: BookOpen } as const;
const allPractices = [...weightedPractices, readingPractice] as const;
const streakPractices = [
  { key: 'sadhana', label: 'Sadhana', Icon: Flame },
  { key: 'japa', label: 'Japa', Icon: Sparkles },
  { key: 'meditation', label: 'Meditation', Icon: Flower2 },
  { key: 'scripture_reading', label: 'Reading', Icon: BookOpen },
  { key: 'gratitude', label: 'Gratitude', Icon: Heart },
] as const;
const periodTabs: Array<{ key: Period; label: string }> = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
];
const categoryNames: Record<string, string> = Object.fromEntries(
  allPractices.map(practice => [practice.key, practice.label]),
);

function safeCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function confirmedSummary(state: SummaryState): CustomerXpSummary | null {
  if (state.status !== 'ready' || state.data.available !== true) return null;
  return state.data;
}

function confirmedReport(state: PeriodReport): XpReport | null {
  if (state.status !== 'ready' || state.data.available !== true) return null;
  return state.data;
}

function dateRows(report: XpReport | null): ConfirmedDay[] {
  return Array.isArray(report?.daily) ? report.daily : [];
}

function activeDay(day: ConfirmedDay): boolean {
  return day.meditation || day.japa || day.mantra || day.gratitude || day.scripture_reading;
}

function periodDays(report: XpReport | null, start: string, end: string): string[] {
  if (!report || !/^\d{4}-\d{2}-\d{2}$/.test(start) || end < start) return [];
  const first = report.historyStartDate && report.historyStartDate > start ? report.historyStartDate : start;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(first) || first > end) return [];
  const dates: string[] = [];
  for (let date = first; date <= end; date = shiftCalendarDate(date, 1)) dates.push(date);
  return dates;
}

function periodCompletion(report: XpReport | null, start: string, end: string): number | null {
  const days = periodDays(report, start, end);
  if (!days.length) return null;
  const rows = new Map(dateRows(report).map(day => [day.local_date, day]));
  return Math.round(days.reduce((sum, date) => sum + (rows.get(date)?.completion ?? 0), 0) / days.length);
}

function periodActivityDays(report: XpReport | null, start: string, end: string): number | null {
  const eligible = new Set(periodDays(report, start, end));
  if (!eligible.size) return null;
  return dateRows(report).filter(day => eligible.has(day.local_date) && activeDay(day)).length;
}

function practiceActivityDays(report: XpReport | null, category: string, start: string, end: string): number | null {
  const eligible = new Set(periodDays(report, start, end));
  if (!eligible.size) return null;
  return dateRows(report).filter(day =>
    eligible.has(day.local_date) && day[category as keyof ConfirmedDay] === true,
  ).length;
}

function activityXp(report: XpReport | null, category: string): number | null {
  const amount = report?.activityXp?.find(item => item.category === category)?.xp;
  return safeCount(amount);
}

function NumberCount({ value, unavailable = '—' }: { value: number | null; unavailable?: string }) {
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (value === null) {
      setShown(null);
      return;
    }
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function' ||
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return;
    }
    let frame = 0;
    const started = performance.now();
    const draw = (now: number) => {
      const progress = Math.min(1, (now - started) / 480);
      setShown(Math.round(value * progress));
      if (progress < 1) frame = window.requestAnimationFrame(draw);
    };
    setShown(0);
    frame = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(frame);
  }, [value]);
  return <>{value === null ? unavailable : (shown ?? value).toLocaleString()}</>;
}

function Skeleton({ wide = false }: { wide?: boolean }) {
  return <span className={`progress-skeleton${wide ? ' is-wide' : ''}`} role="status" aria-label="Loading confirmed progress"/>;
}

function SummaryStatus({ summary, report, onRetry }: {
  summary: SummaryState;
  report: PeriodReport;
  onRetry: () => void;
}) {
  const failed = summary.status === 'error' || summary.status === 'unavailable'
    ? summary
    : report.status === 'error' || report.status === 'unavailable' ? report : null;
  if (failed) return <div className={`premium-progress-notice ${failed.status}`} role={failed.status === 'error' ? 'alert' : 'status'}>
    <span>{failed.message}</span>
    {failed.status === 'error' && <button type="button" onClick={onRetry}>Retry</button>}
  </div>;
  if (summary.status === 'loading' || report.status === 'loading') {
    return <div className="premium-progress-notice is-loading" role="status">Loading confirmed progress…</div>;
  }
  return null;
}

function streakValue(summary: CustomerXpSummary | null, key: string): number | null {
  const item = summary?.streaks?.find(streak => streak.category === key);
  return safeCount(item?.current);
}

function StreakSection({ summary, selected, onSelect }: {
  summary: CustomerXpSummary | null;
  selected: string;
  onSelect: (key: string) => void;
}) {
  return <section className="premium-streaks" aria-labelledby="streak-title">
    <div className="premium-section-label" id="streak-title">DAY STREAKS</div>
    <div className="premium-streak-row">
      {streakPractices.map(({ key, label, Icon }) => {
        const value = streakValue(summary, key);
        const active = value !== null && value > 0;
        return <button
          key={key}
          type="button"
          className={`premium-streak${active ? ' is-active' : ''}${selected === key ? ' is-selected' : ''}`}
          onClick={() => onSelect(key)}
          aria-pressed={selected === key}
          aria-controls="selected-practice-detail"
        >
          <span className="premium-streak-icon"><Icon size={20} strokeWidth={1.6}/></span>
          <strong>{value === null ? '—' : value}</strong>
          <span className="premium-streak-days">{value === null ? 'days' : value === 1 ? 'day' : 'days'}</span>
          <span className="premium-streak-name">{label}</span>
        </button>;
      })}
    </div>
  </section>;
}

function XPOverview({ summary, today, week, month }: {
  summary: SummaryState;
  today: PeriodReport;
  week: PeriodReport;
  month: PeriodReport;
}) {
  const data = confirmedSummary(summary);
  const totalXp = safeCount(data?.totalXp);
  const level = data?.level;
  const currentLevel = safeCount(level?.number);
  const remaining = safeCount(level?.remainingXp);
  const nextRequired = level?.nextName && totalXp !== null && remaining !== null ? totalXp + remaining : null;
  const percent = typeof level?.progressPercent === 'number' &&
    Number.isFinite(level.progressPercent) && level.progressPercent >= 0 && level.progressPercent <= 100
    ? level.progressPercent : null;
  const summaryLoading = summary.status === 'loading';
  const periodValue = (report: PeriodReport, field: 'todayXp' | 'weekXp' | 'monthXp') => {
    const result = confirmedReport(report);
    return result ? safeCount(result[field] ?? null) : null;
  };
  const showValue = (value: number | null, loading: boolean) => loading ? <Skeleton/> : <NumberCount value={value}/>;

  return <section className="premium-xp" aria-labelledby="xp-overview-title">
    <div className="premium-xp-heading">
      <div><span className="premium-section-label">CONFIRMED XP</span><h2 id="xp-overview-title">Your progress</h2></div>
      <div className="premium-level">
        <span className="premium-level-number">{currentLevel === null ? '—' : `LEVEL ${currentLevel}`}</span>
        <strong>{level?.name ?? (summaryLoading ? 'Loading…' : 'Unavailable')}</strong>
      </div>
    </div>
    <div className="premium-xp-primary">
      <div><span className="premium-metric-label">Lifetime XP</span><strong className="premium-xp-total">{showValue(totalXp, summaryLoading)} <small>XP</small></strong></div>
      <div className="premium-xp-metrics">
        <Metric label="Current XP" value={totalXp} loading={summaryLoading}/>
        <Metric label="Today" value={periodValue(today, 'todayXp')} loading={today.status === 'loading'}/>
        <Metric label="This week" value={periodValue(week, 'weekXp')} loading={week.status === 'loading'}/>
        <Metric label="This month" value={periodValue(month, 'monthXp')} loading={month.status === 'loading'}/>
      </div>
    </div>
    <div className="premium-level-progress">
      <div className="premium-level-track">
        {percent !== null && <span style={{ width: `${percent}%` }}/>}
      </div>
      <div className="premium-level-caption">
        {level?.nextName && nextRequired !== null && remaining !== null
          ? <><span>Next level · {level.nextName} · {nextRequired.toLocaleString()} XP required</span><strong>{remaining.toLocaleString()} XP to go</strong></>
          : level && !level.nextName
            ? <><span>Highest configured level reached</span><strong>Journey continues</strong></>
            : <><span>{summaryLoading ? 'Level progress loading' : 'Level progress unavailable'}</span><strong>—</strong></>}
      </div>
    </div>
    {data && totalXp !== null && <p className="premium-xp-footnote">The XP model has one account balance; current and lifetime XP reflect the same confirmed balance.</p>}
  </section>;
}

function Metric({ label, value, loading }: { label: string; value: number | null; loading: boolean }) {
  return <div className="premium-xp-metric"><span>{label}</span><strong>{loading ? <Skeleton/> : <NumberCount value={value}/>}</strong></div>;
}

function PracticeSummary({ period, report, summary, currentDate }: {
  period: Period;
  report: PeriodReport;
  summary: SummaryState;
  currentDate: string | null;
}) {
  const data = confirmedReport(report);
  const summaryData = confirmedSummary(summary);
  const todayRow = data?.daily?.find(day => day.local_date === currentDate);
  const dailyFlags = summaryData?.daily;
  const start = period === 'daily' ? currentDate
    : period === 'weekly' && currentDate ? mondayOf(currentDate)
    : currentDate ? `${currentDate.slice(0, 7)}-01` : null;
  const end = currentDate;
  const knownDays = start && end ? new Set(periodDays(data, start, end)) : new Set<string>();

  return <section className="premium-section" aria-labelledby="practice-summary-title">
    <div className="premium-section-heading"><div><span className="premium-section-label">{period.toUpperCase()} PRACTICE</span><h2 id="practice-summary-title">Practice summary</h2></div></div>
    <div className="premium-practice-list">
      {allPractices.map(({ key, label, Icon }) => {
        const isToday = period === 'daily';
        const done = key === 'scripture_reading'
          ? isToday ? todayRow?.scripture_reading : undefined
          : isToday ? dailyFlags?.[key] : undefined;
        const count = !isToday && start && end ? practiceActivityDays(data, key, start, end) : null;
        const xp = activityXp(data, key);
        const available = !!data;
        const text = isToday
          ? done === undefined ? 'Status unavailable' : done ? 'Confirmed today' : 'Not completed today'
          : count === null ? 'History unavailable' : `${count} active ${count === 1 ? 'day' : 'days'}`;
        return <article className={`premium-practice-row${key === 'scripture_reading' ? ' is-reading' : ''}`} key={key}>
          <span className="premium-practice-icon"><Icon size={18}/></span>
          <div className="premium-practice-copy">
            <strong>{label}</strong>
            <span>{text}{key === 'scripture_reading' ? ' · separate from weighted Sadhana' : ''}</span>
          </div>
          <div className="premium-practice-xp">
            <strong>{available && xp !== null ? `+${xp.toLocaleString()}` : '—'}</strong>
            <span>XP</span>
          </div>
        </article>;
      })}
    </div>
  </section>;
}

function mondayOf(date: string): string {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return shiftCalendarDate(date, weekday === 0 ? -6 : 1 - weekday);
}

function DailyView({ state, summary, currentDate }: {
  state: PeriodReport;
  summary: SummaryState;
  currentDate: string | null;
}) {
  const report = confirmedReport(state);
  const data = confirmedSummary(summary);
  const daily = data?.daily;
  const completed = daily
    ? weightedPractices.filter(({ key }) => daily[key]).length
    : null;
  const pending = daily
    ? weightedPractices.filter(({ key }) => !daily[key]).map(practice => practice.label)
    : [];
  const percent = safeCount(daily?.completionPercent);
  const awards = (report?.transactions ?? [])
    .filter(row => row.kind === 'award' && row.category && safeCount(row.xp_amount) !== null)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const todayRows = report?.daily?.filter(day => day.local_date === currentDate) ?? [];
  const readingDone = todayRows[0]?.scripture_reading;

  return <>
    <section className="premium-section" aria-labelledby="daily-completion-title">
      <div className="premium-section-heading"><div><span className="premium-section-label">TODAY</span><h2 id="daily-completion-title">Today's completion</h2></div></div>
      <div className="premium-daily-overview">
        <div className="premium-completion-value"><strong>{percent === null ? '—' : `${percent}%`}</strong><span>weighted Sadhana</span></div>
        <div><span className="premium-metric-label">Completed</span><strong>{completed === null ? '—' : `${completed} / 4`}</strong></div>
        <div><span className="premium-metric-label">Pending</span><strong>{daily ? pending.length : '—'}</strong></div>
        <div><span className="premium-metric-label">Scripture reading</span><strong>{readingDone === undefined ? '—' : readingDone ? 'Complete' : 'Pending'}</strong></div>
      </div>
      {pending.length > 0 && <p className="premium-muted">Pending: {pending.join(', ')}</p>}
    </section>
    <PracticeSummary period="daily" report={state} summary={summary} currentDate={currentDate}/>
    <section className="premium-section" aria-labelledby="daily-timeline-title">
      <div className="premium-section-heading"><div><span className="premium-section-label">LEDGER CONFIRMED</span><h2 id="daily-timeline-title">Today's activity</h2></div></div>
      {awards.length ? <ol className="premium-timeline">
        {awards.map(row => <li key={row.id}>
          <span className="premium-timeline-dot"/>
          <div><strong>{categoryNames[row.category!] ?? 'Practice'}</strong><time dateTime={row.created_at}>{formatDateTime(row.created_at, data?.timezone)}</time></div>
          <b>+{row.xp_amount.toLocaleString()} XP</b>
        </li>)}
      </ol> : report
        ? <EmptyState text="No confirmed XP activity has been recorded today."/>
        : <EmptyState text="Today's activity is unavailable until confirmed data loads."/>}
      <p className="premium-muted">Only confirmed ledger awards appear in this timeline.</p>
    </section>
  </>;
}

function WeeklyView({ state, currentDate }: { state: PeriodReport; currentDate: string | null }) {
  const report = confirmedReport(state);
  if (!currentDate) return <EmptyState text="Weekly activity is unavailable until the account date is confirmed."/>;
  if (!report) return <EmptyState text="Confirmed weekly activity is unavailable."/>;
  const start = mondayOf(currentDate);
  const xpByDay = xpByDate(report);
  const dates = Array.from({ length: 7 }, (_, index) => shiftCalendarDate(start, index));
  const values = dates.map(date => xpByDay.get(date) ?? 0);
  const max = Math.max(1, ...values);
  const activeDays = periodActivityDays(report, start, currentDate);
  const completion = periodCompletion(report, start, currentDate);
  const expectedDays = periodDays(report, start, currentDate).length;
  const consistency = activeDays === null || expectedDays === 0 ? null : Math.round(activeDays / expectedDays * 100);

  return <>
    <section className="premium-section" aria-label="Weekly overview">
      <div className="premium-summary-grid">
        <SummaryMetric label="Weekly XP" value={safeCount(report?.weekXp)}/>
        <SummaryMetric label="Active days" value={activeDays} suffix={activeDays === 1 ? 'day' : 'days'}/>
        <SummaryMetric label="Average daily completion" value={completion} suffix={completion === null ? '' : '%'}/>
        <SummaryMetric label="Consistency" value={consistency} suffix={consistency === null ? '' : '%'}/>
      </div>
    </section>
    <section className="premium-section" aria-labelledby="weekly-chart-title">
      <div className="premium-section-heading"><div><span className="premium-section-label">MONDAY — SUNDAY</span><h2 id="weekly-chart-title">Seven-day XP</h2></div></div>
      <div className="premium-bar-chart" role="img" aria-label="Confirmed XP by day for this week">
        {dates.map((date, index) => {
          const value = values[index];
          const day = new Date(`${date}T12:00:00Z`).toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' });
          return <div className={`premium-bar-day${date > currentDate ? ' is-future' : ''}`} key={date} title={`${day}: ${date > currentDate ? 'upcoming' : `${value} confirmed XP`}`}>
            <strong>{date > currentDate ? '—' : value.toLocaleString()}</strong>
            <span className="premium-bar-track"><i style={{ height: `${value ? Math.max(5, value / max * 100) : 0}%` }}/></span>
            <span>{day}</span>
          </div>;
        })}
      </div>
    </section>
    <PracticeSummary period="weekly" report={state} summary={{ status: 'unavailable', message: 'Weekly practice summary uses the confirmed period report.' }} currentDate={currentDate}/>
    <p className="premium-muted">Active days reflect persisted practice records. Missing XP awards are never estimated.</p>
  </>;
}

function MonthlyView({ state, summary, currentDate }: { state: PeriodReport; summary: SummaryState; currentDate: string | null }) {
  const report = confirmedReport(state);
  if (!currentDate) return <EmptyState text="Monthly activity is unavailable until the account date is confirmed."/>;
  if (!report) return <EmptyState text="Confirmed monthly activity is unavailable."/>;
  const monthStart = `${currentDate.slice(0, 7)}-01`;
  const lastDay = new Date(Date.UTC(Number(currentDate.slice(0, 4)), Number(currentDate.slice(5, 7)), 0)).getUTCDate();
  const monthEnd = `${currentDate.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;
  const end = monthEnd < currentDate ? monthEnd : currentDate;
  const rows = new Map(dateRows(report).map(day => [day.local_date, day]));
  const xpByDay = xpByDate(report);
  const activeDays = periodActivityDays(report, monthStart, end);
  const completion = periodCompletion(report, monthStart, end);
  const eligibleDays = periodDays(report, monthStart, end);
  const consistency = activeDays === null || !eligibleDays.length ? null : Math.round(activeDays / eligibleDays.length * 100);
  const calendar = buildMonthCalendar(`${currentDate.slice(0, 7)}-01`);
  const bars = Array.from({ length: Number(end.slice(-2)) }, (_, index) => shiftCalendarDate(monthStart, index));
  const maxXp = Math.max(1, ...bars.map(date => xpByDay.get(date) ?? 0));

  return <>
    <section className="premium-section" aria-label="Monthly overview">
      <div className="premium-summary-grid">
        <SummaryMetric label="Monthly XP" value={safeCount(report?.monthXp)}/>
        <SummaryMetric label="Active days" value={activeDays} suffix={activeDays === 1 ? 'day' : 'days'}/>
        <SummaryMetric label="Monthly completion" value={completion} suffix={completion === null ? '' : '%'}/>
        <SummaryMetric label="Consistency" value={consistency} suffix={consistency === null ? '' : '%'}/>
      </div>
    </section>
    <section className="premium-section" aria-labelledby="monthly-calendar-title">
      <div className="premium-section-heading"><div><span className="premium-section-label">{new Date(`${monthStart}T12:00:00Z`).toLocaleDateString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</span><h2 id="monthly-calendar-title">Practice calendar</h2></div></div>
      <div className="premium-calendar" role="grid" aria-label="Monthly confirmed practice activity">
        {['S','M','T','W','T','F','S'].map((day, index) => <span className="premium-calendar-weekday" role="columnheader" key={`${day}-${index}`}>{day}</span>)}
        {calendar.map(cell => {
          const day = rows.get(cell.date);
          const inHistory = !!report?.historyStartDate && cell.date >= report.historyStartDate && cell.date <= currentDate;
          const active = !!day && activeDay(day);
          const completionValue = day ? Math.max(0, Math.min(100, day.completion)) : 0;
          return <span
            key={cell.date}
            className={`premium-calendar-cell${cell.inMonth ? '' : ' is-outside'}${cell.date > currentDate ? ' is-future' : ''}${active ? ' is-active' : ''}${inHistory && !active ? ' is-empty' : ''}`}
            role="gridcell"
            title={`${cell.date}: ${cell.date > currentDate ? 'upcoming' : day ? `${completionValue}% confirmed completion` : inHistory ? 'No confirmed practice' : 'History unavailable'}`}
            style={active ? { '--completion': `${completionValue}%` } as CSSProperties : undefined}
          >{Number(cell.date.slice(-2))}</span>;
        })}
      </div>
      <p className="premium-muted">Gold marks days with confirmed practice. Days before your history start remain unclassified.</p>
    </section>
    <section className="premium-section" aria-labelledby="monthly-chart-title">
      <div className="premium-section-heading"><div><span className="premium-section-label">CONFIRMED AWARDS</span><h2 id="monthly-chart-title">Monthly XP</h2></div></div>
      {bars.length ? <div className="premium-month-chart" role="img" aria-label="Daily confirmed XP for this month">
        {bars.map(date => {
          const value = xpByDay.get(date) ?? 0;
          return <span key={date} title={`${date}: ${value.toLocaleString()} confirmed XP`} className={value ? 'has-xp' : ''}>
            <i style={{ height: `${value ? Math.max(5, value / maxXp * 100) : 0}%` }}/>
          </span>;
        })}
      </div> : <EmptyState text="Monthly XP chart is unavailable."/>}
    </section>
    <PracticeSummary period="monthly" report={state} summary={{ status: 'unavailable', message: 'Monthly practice summary uses the confirmed period report.' }} currentDate={currentDate}/>
    <section className="premium-section">
      <div className="premium-section-heading"><div><span className="premium-section-label">STREAK OVERVIEW</span><h2>Monthly streak overview</h2></div></div>
      <div className="premium-summary-grid">
        {streakPractices.map(({ key, label }) => <div key={key}><SummaryMetric label={`${label} current streak`} value={streakValue(confirmedSummary(summary), key)} suffix="days"/></div>)}
      </div>
    </section>
  </>;
}

function SummaryMetric({ label, value, suffix = '' }: { label: string; value: number | null; suffix?: string }) {
  return <div className="premium-summary-metric"><span>{label}</span><strong>{value === null ? '—' : <><NumberCount value={value}/> {suffix}</>}</strong></div>;
}

function xpByDate(report: XpReport | null): Map<string, number> {
  const values = new Map<string, number>();
  for (const transaction of report?.transactions ?? []) {
    if (transaction.kind !== 'award' || !transaction.category || safeCount(transaction.xp_amount) === null) continue;
    values.set(transaction.local_date, (values.get(transaction.local_date) ?? 0) + transaction.xp_amount);
  }
  return values;
}

function SelectedPractice({ selected, summary, today, week, currentDate }: {
  selected: string;
  summary: SummaryState;
  today: PeriodReport;
  week: PeriodReport;
  currentDate: string | null;
}) {
  const info = streakPractices.find(practice => practice.key === selected) ?? streakPractices[0];
  const { Icon } = info;
  const value = streakValue(confirmedSummary(summary), info.key);
  const category = info.key === 'scripture_reading' ? 'scripture_reading' : info.key;
  const timeline = confirmedReport(today)?.transactions?.filter(row => row.kind === 'award' && row.category === category) ?? [];
  const timeframe = confirmedReport(week);
  const periodXP = selected === 'sadhana' ? null : activityXp(timeframe, category);
  const todayFlag = selected === 'sadhana' ? confirmedSummary(summary)?.daily?.complete
    : selected === 'scripture_reading'
      ? confirmedReport(today)?.daily?.find(day => day.local_date === currentDate)?.scripture_reading
      : confirmedSummary(summary)?.daily?.[selected as keyof NonNullable<CustomerXpSummary['daily']>];

  return <section className="premium-section premium-selected-practice" id="selected-practice-detail" aria-live="polite">
    <div className="premium-section-heading">
      <div><span className="premium-section-label">SELECTED PRACTICE</span><h2><Icon size={20}/>{info.label}</h2></div>
        <strong className="premium-selected-streak">{value === null ? '—' : value} <small>{value === 1 ? 'day' : 'days'}</small></strong>
    </div>
    <p>{todayFlag === undefined ? 'Confirmed activity is unavailable for today.' : todayFlag ? 'Confirmed activity recorded today.' : 'No confirmed activity recorded today.'}</p>
    {periodXP !== null && <p>{periodXP.toLocaleString()} XP confirmed this week.</p>}
    {timeline.length > 0 && <ul className="premium-selected-events">{timeline.slice(0, 4).map(row =>
      <li key={row.id}>{formatDateTime(row.created_at, confirmedSummary(summary)?.timezone)} · +{row.xp_amount.toLocaleString()} XP</li>,
    )}</ul>}
  </section>;
}

function EmptyState({ text }: { text: string }) {
  return <div className="premium-empty">{text}</div>;
}

function DevelopmentXpDiagnostic() {
  const [diagnostic, setDiagnostic] = useState<XpDiagnostic | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  if (!import.meta.env.DEV) return null;
  const run = async () => {
    setLoading(true);
    setError(null);
    try {
      setDiagnostic(await customerXp.diagnostic());
    } catch (cause) {
      setDiagnostic(null);
      setError(cause instanceof Error ? cause.message : 'Read-only diagnostic unavailable.');
    } finally {
      setLoading(false);
    }
  };
  return <details className="premium-dev-diagnostic">
    <summary>Development-only XP diagnostic</summary>
    <p>Read-only check. No test award or balance change is performed.</p>
    <button type="button" onClick={() => void run()} disabled={loading}>{loading ? 'Checking…' : 'Run diagnostic'}</button>
    {error && <p role="alert">{error}</p>}
    {diagnostic && <dl>
      <dt>Authenticated</dt><dd>Yes</dd>
      <dt>Client XP flag</dt><dd>{customerXpEnabled ? 'Enabled' : 'Disabled'}</dd>
      <dt>Server API flag</dt><dd>{diagnostic.serverApiEnabled ? 'Enabled' : 'Disabled'}</dd>
      <dt>Database award flag</dt><dd>Not exposed to customer diagnostics</dd>
      <dt>Progress account</dt><dd>{diagnostic.progressAccount.replaceAll('_', ' ')}</dd>
      <dt>Current / lifetime XP</dt><dd>{diagnostic.currentXp ?? 'Unavailable'} / {diagnostic.totalXp ?? 'Unavailable'}</dd>
      <dt>Today's XP</dt><dd>{diagnostic.todayXp ?? 'Unavailable'}</dd>
      <dt>Level</dt><dd>{diagnostic.level ? `${diagnostic.level.number} · ${diagnostic.level.name}` : 'Unavailable'}</dd>
      <dt>Recent confirmed awards (last 20)</dt><dd>{diagnostic.recentConfirmedAwardCount ?? 'Unavailable'}</dd>
      <dt>Latest confirmed award</dt><dd>{diagnostic.latestConfirmedAwardDate ?? 'None confirmed'}</dd>
      <dt>Deployment approvals</dt><dd>{Object.entries(diagnostic.deploymentApprovals).map(([name, approved]) => `${name}: ${approved ? 'approved' : 'not approved'}`).join(' · ')}</dd>
      <dt>Finalizer test</dt><dd>{diagnostic.finalizerResult.status} — {diagnostic.finalizerResult.reason}</dd>
    </dl>}
  </details>;
}

function formatDateTime(value: string, timezone?: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Time unavailable';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium', timeStyle: 'short', ...(timezone ? { timeZone: timezone } : {}),
    }).format(date);
  } catch {
    return 'Time unavailable';
  }
}

export function PremiumProgressDashboard({ onBack, initialPeriod = 'daily' }: {
  onBack: () => void;
  initialPeriod?: Period;
}) {
  const [period, setPeriod] = useState<Period>(initialPeriod);
  const [selectedPractice, setSelectedPractice] = useState('sadhana');
  const data = useProgressData();
  const current = data.currentDate;
  const periodReport = period === 'daily' ? data.today : period === 'weekly' ? data.week : data.distribution;
  const monthReport = data.distribution;
  const summary = confirmedSummary(data.summary);

  return <main className="premium-progress-page">
    <header className="premium-progress-header">
      <button type="button" className="premium-back" onClick={onBack} aria-label="Back to Sadhana">‹</button>
      <div><span className="premium-section-label">MY PROGRESS</span><h1>Keep the sacred flame</h1><p>A quiet record of your confirmed practice</p></div>
      <span className="premium-header-flame" aria-hidden="true"><Flame size={25}/></span>
    </header>

    <StreakSection summary={summary} selected={selectedPractice} onSelect={setSelectedPractice}/>
    <XPOverview summary={data.summary} today={data.today} week={data.week} month={monthReport}/>

    <nav className="premium-period-tabs" role="tablist" aria-label="Progress period">
      {periodTabs.map(tab => <button
        key={tab.key}
        type="button"
        role="tab"
          id={`progress-tab-${tab.key}`}
          aria-controls="progress-period-panel"
        aria-selected={period === tab.key}
        onClick={() => setPeriod(tab.key)}
      >{tab.label}</button>)}
    </nav>

    <SummaryStatus summary={data.summary} report={periodReport} onRetry={data.refresh}/>
    <div role="tabpanel" id="progress-period-panel" aria-labelledby={`progress-tab-${period}`}>
      <SelectedPractice selected={selectedPractice} summary={data.summary} today={data.today} week={data.week} currentDate={current}/>
      {period === 'daily'
          ? <DailyView state={data.today} summary={data.summary} currentDate={current}/>
          : period === 'weekly'
            ? <WeeklyView state={data.week} currentDate={current}/>
            : <MonthlyView state={data.distribution} summary={data.summary} currentDate={current}/>}
    </div>
    <DevelopmentXpDiagnostic/>
  </main>;
}
