import React, { useState } from 'react';
import {
  ArrowLeft, Flame, Flower2, Heart, Sparkles, BookOpen, Award,
} from 'lucide-react';
import { useUnifiedSadhana } from './UnifiedSadhanaContext';
import { useSadhanaOverview } from './useSadhanaOverview';
import { SpiritualGrowthPanel } from './SpiritualGrowthPanel';
import { phase2Features } from '../../lib/phase2Features';
import { ConfirmedOverview, ConfirmedJourney } from './UnifiedProgress';
import { buildMonthCalendar, dateInTimezone, shiftDate, shiftMonth } from './dashboard';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import './progress-dashboard.css';
import './premium-progress-dashboard.css';

type Period = 'daily' | 'weekly' | 'monthly';

const categoryLabels: Record<string, string> = {
  meditation: 'Meditation',
  japa: 'Japa',
  mantra: 'Mantra',
  gratitude: 'Gratitude',
  scripture_reading: 'Scripture Reading',
};

const categoryIcons: Record<string, React.ElementType> = {
  meditation: Flower2,
  japa: Sparkles,
  mantra: Flame,
  gratitude: Heart,
  scripture_reading: BookOpen,
};

export function SpiritualProgressDashboard({ onBack, initialPeriod = 'daily' }: {
  onBack: () => void;
  initialPeriod?: Period;
}) {
  const unified = useUnifiedSadhana();
  const data = useSadhanaOverview();
  const [period, setPeriod] = useState<Period>(initialPeriod);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const tz = unified.snapshot?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    return dateInTimezone(new Date(), tz).slice(0, 7);
  });

  // If unified client is configured, show the confirmed journey view
  if (unified.client.configured && unified.status === 'ready') {
    return <ConfirmedJourney onBack={onBack}/>;
  }

  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const today = dateInTimezone(new Date(), tz);

  const completedMeditation = (data.meditation?.sessions ?? []).filter(s => s.status === 'completed');
  const savedSessions = (cat: 'japa' | 'mantra' | 'gratitude' | 'scripture_reading') =>
    data.practiceHistory?.[cat]?.sessions.filter(s => s.status === 'completed') ?? [];

  const meditationDates = completedMeditation.map(s => dateInTimezone(new Date(s.started_at), tz));
  const japaDates = savedSessions('japa').map(s => dateInTimezone(new Date(s.completed_at ?? s.started_at), tz));
  const mantraDates = savedSessions('mantra').map(s => dateInTimezone(new Date(s.completed_at ?? s.started_at), tz));
  const gratitudeDates = savedSessions('gratitude').map(s => dateInTimezone(new Date(s.completed_at ?? s.started_at), tz));
  const scriptureDates = savedSessions('scripture_reading').map(s => dateInTimezone(new Date(s.completed_at ?? s.started_at), tz));

  const datesFor = (cat: string): string[] => {
    if (cat === 'meditation') return meditationDates;
    if (cat === 'japa') return japaDates;
    if (cat === 'mantra') return mantraDates;
    if (cat === 'gratitude') return gratitudeDates;
    return scriptureDates;
  };

  const weeklyDays = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDate(today, i - 6);
    const cats = Object.keys(categoryLabels).filter(cat => datesFor(cat).includes(date));
    return { date, label: new Intl.DateTimeFormat('en', { timeZone: 'UTC', weekday: 'short' }).format(new Date(`${date}T12:00:00Z`)), cats };
  });

  const monthCells = buildMonthCalendar(`${calendarMonth}-01`);

  const practiceCards = Object.keys(categoryLabels).map(cat => {
    const dates = datesFor(cat);
    const todayDone = dates.includes(today);
    const totalSessions = cat === 'meditation'
      ? completedMeditation.length
      : savedSessions(cat as 'japa' | 'mantra' | 'gratitude' | 'scripture_reading').length;
    const Icon = categoryIcons[cat];
    return { cat, label: categoryLabels[cat], Icon, todayDone, totalSessions, dates };
  });

  const streakRows = phase2Features.streaks ? [
    { key: 'sadhana', label: 'Daily Sadhana', current: data.progress?.current_streak ?? null, longest: data.progress?.longest_streak ?? null },
    ...practiceCards.map(card => {
      const sorted = [...card.dates].filter(d => d <= today).sort();
      let streak = 0;
      let cursor = today;
      while (sorted.includes(cursor)) { streak++; cursor = shiftDate(cursor, -1); }
      return { key: card.cat, label: card.label, current: streak || null, longest: null };
    }),
  ] : [];

  return (
    <main className="premium-progress-page">
      <header className="premium-progress-header">
        <button type="button" className="premium-back" onClick={onBack} aria-label="Back to Sadhana">‹</button>
        <div>
          <span className="premium-section-label">MY SPIRITUAL JOURNEY</span>
          <h1>My Progress</h1>
          <p>Your personal practice record</p>
        </div>
        <span className="premium-header-flame" aria-hidden="true"><Flame size={25}/></span>
      </header>

      {/* Streaks */}
      {phase2Features.streaks && <section className="premium-streaks" aria-labelledby="streak-title">
        <div className="premium-section-label" id="streak-title">DAY STREAKS</div>
        <div className="premium-streak-row">
          {streakRows.map(row => (
            <div key={row.key} className={`premium-streak${row.current ? ' is-active' : ''}`}>
              <strong>{row.current ?? '—'}</strong>
              <span className="premium-streak-days">{row.current === 1 ? 'day' : 'days'}</span>
              <span className="premium-streak-name">{row.label}</span>
            </div>
          ))}
        </div>
      </section>}

      {/* Spiritual Growth Panel (non-XP) */}
      {(phase2Features.xp || phase2Features.streaks) && <SpiritualGrowthPanel/>}

      {/* Period tabs */}
      <nav className="premium-period-tabs" role="tablist" aria-label="Progress period">
        {(['daily', 'weekly', 'monthly'] as Period[]).map(tab => (
          <button key={tab} type="button" role="tab"
            aria-selected={period === tab}
            onClick={() => setPeriod(tab)}
          >{tab[0].toUpperCase() + tab.slice(1)}</button>
        ))}
      </nav>

      <div role="tabpanel">
        {period === 'daily' && (
          <section className="premium-section" aria-labelledby="daily-title">
            <div className="premium-section-heading">
              <div><span className="premium-section-label">TODAY</span><h2 id="daily-title">Today's practices</h2></div>
            </div>
            <div className="premium-practice-list">
              {practiceCards.map(({ cat, label, Icon, todayDone }) => (
                <article key={cat} className={`premium-practice-row${cat === 'scripture_reading' ? ' is-reading' : ''}`}>
                  <span className="premium-practice-icon"><Icon size={18}/></span>
                  <div className="premium-practice-copy">
                    <strong>{label}</strong>
                    <span>{todayDone ? 'Completed today' : 'Not yet completed'}{cat === 'scripture_reading' ? ' · separate from weighted Sadhana' : ''}</span>
                  </div>
                  {phase2Features.xp && <div className="premium-practice-xp">
                    <strong>{todayDone ? '✦' : '◇'}</strong>
                  </div>}
                </article>
              ))}
            </div>
          </section>
        )}

        {period === 'weekly' && (
          <section className="premium-section" aria-labelledby="weekly-title">
            <div className="premium-section-heading">
              <div><span className="premium-section-label">LAST 7 DAYS</span><h2 id="weekly-title">Weekly activity</h2></div>
            </div>
            <div className="premium-bar-chart" role="img" aria-label="Practice activity by day this week">
              {weeklyDays.map(day => (
                <div key={day.date} className={`premium-bar-day${day.date > today ? ' is-future' : ''}`}
                  title={`${day.label}: ${day.cats.length} practice${day.cats.length !== 1 ? 's' : ''}`}>
                  <strong>{day.date > today ? '—' : day.cats.length || '·'}</strong>
                  <span className="premium-bar-track">
                    <i style={{ height: `${day.cats.length ? Math.max(15, day.cats.length / 5 * 100) : 0}%` }}/>
                  </span>
                  <span>{day.label}</span>
                </div>
              ))}
            </div>
            <p className="premium-muted">Bars show number of practice categories completed each day.</p>
          </section>
        )}

        {period === 'monthly' && (
          <section className="premium-section" aria-labelledby="monthly-title">
            <div className="premium-section-heading">
              <div className="premium-chart-header">
                <button aria-label="Previous month" onClick={() => setCalendarMonth(shiftMonth(calendarMonth, -1))}><ChevronLeft size={16}/></button>
                <span className="premium-section-label" id="monthly-title">{calendarMonth}</span>
                <button aria-label="Next month" disabled={calendarMonth >= today.slice(0, 7)} onClick={() => setCalendarMonth(shiftMonth(calendarMonth, 1))}><ChevronRight size={16}/></button>
              </div>
              <h2>Practice calendar</h2>
            </div>
            <div className="premium-calendar" role="grid" aria-label="Monthly practice activity">
              {['S','M','T','W','T','F','S'].map((d, i) => <span key={`${d}-${i}`} className="premium-calendar-weekday" role="columnheader">{d}</span>)}
              {monthCells.map(cell => {
                const activeCats = Object.keys(categoryLabels).filter(cat => datesFor(cat).includes(cell.date));
                const active = activeCats.length > 0;
                const future = cell.date > today;
                return (
                  <span key={cell.date}
                    className={`premium-calendar-cell${cell.inMonth ? '' : ' is-outside'}${future ? ' is-future' : ''}${active ? ' is-active' : ''}`}
                    role="gridcell"
                    title={`${cell.date}: ${future ? 'upcoming' : active ? activeCats.map(c => categoryLabels[c]).join(', ') : 'No practice recorded'}`}
                    style={active ? { '--completion': `${Math.min(100, activeCats.length * 20)}%` } as React.CSSProperties : undefined}
                  >{Number(cell.date.slice(-2))}</span>
                );
              })}
            </div>
            <p className="premium-muted">Gold marks days with recorded practice activity.</p>
          </section>
        )}

        {phase2Features.achievements && <section className="premium-section" aria-labelledby="milestones-title">
          <div className="premium-section-heading">
            <div><span className="premium-section-label">MILESTONES OF DEVOTION</span><h2 id="milestones-title">Achievements</h2></div>
          </div>
          {phase2Features.achievements && unified.snapshot?.achievements.length ? (
            <div className="progress-achievement-grid">
              {unified.snapshot.achievements.slice(0, 4).map(item => (
                <article className="progress-achievement sadhana-panel" key={item.id}>
                  <span className="progress-achievement-icon"><Award size={21}/></span>
                  <span className="progress-unlocked">Unlocked</span>
                  <h3>{item.name}</h3>
                  <small>{new Date(item.unlockedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</small>
                </article>
              ))}
            </div>
          ) : (
            <p className="premium-muted">Your milestones will appear here as they are unlocked.</p>
          )}
        </section>}
      </div>
    </main>
  );
}
