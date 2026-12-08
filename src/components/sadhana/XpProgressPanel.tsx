import React from 'react';
import { useXpProgress } from '../../hooks/useXpProgress';
import { LEVELS, PRACTICE_WEIGHTS, DAILY_COMPLETION_THRESHOLD } from '../../services/sadhana/progressConfig';

const PRACTICE_LABELS = { meditation: 'Meditation', japa: 'Japa', mantra: 'Mantra', gratitude: 'Gratitude' } as const;
const PRACTICE_XP = { meditation: 10, japa: 10, mantra: 6, gratitude: 3 } as const;
// Mantra and Gratitude XP are pending server-side verification.
const PRACTICE_CONFIRMED: Record<keyof typeof PRACTICE_XP, boolean> = {
  meditation: true,
  japa: true,
  mantra: false,
  gratitude: false,
};

export function XpProgressPanel() {
  const { loading, progress, level, uid } = useXpProgress();

  if (!uid) return (
    <section className="sadhana-panel" style={{ textAlign: 'center', padding: '20px 16px' }}>
      <p className="sadhana-footnote">Sign in to view your XP and level progress.</p>
    </section>
  );

  if (loading) return (
    <section className="sadhana-panel" style={{ textAlign: 'center', padding: '20px 16px' }}>
      <p className="sadhana-footnote" role="status">Loading your XP…</p>
    </section>
  );

  if (!progress || !level) return (
    <section className="sadhana-panel" style={{ textAlign: 'center', padding: '20px 16px' }}>
      <p className="sadhana-footnote">Complete your first verified practice to begin earning XP.</p>
    </section>
  );

  const nextLevel = LEVELS.find(l => l.level === level.levelNumber + 1);
  const todayDone = {
    meditation: progress.today_meditation_done,
    japa: progress.today_japa_done,
    mantra: progress.today_mantra_done,
    gratitude: progress.today_gratitude_done,
  };
  const dailyPct = progress.today_completion_percentage ?? 0;
  const isDailyComplete = dailyPct >= DAILY_COMPLETION_THRESHOLD * 100;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

      {/* ── Level card ── */}
      <section className="sadhana-panel sadhana-level">
        <span className="sadhana-eyebrow">LEVEL {level.levelNumber} · YOUR SPIRITUAL JOURNEY</span>
        <h2 style={{ margin: '4px 0 8px', fontSize: 20, color: '#F2C377' }}>{level.levelName}</h2>
        <p style={{ fontSize: 'var(--font-secondary)', color: '#D4A85F', marginBottom: 8 }}>
          <strong style={{ fontSize: 22, color: '#F0D6A4' }}>{progress.total_xp.toLocaleString()}</strong> XP earned
        </p>
        <progress
          aria-label="XP progress toward next level"
          max={100}
          value={level.progressPercent}
          style={{ width: '100%', height: 6, accentColor: '#D4A85F' }}
        />
        <p style={{ fontSize: 'var(--font-meta)', color: '#A6834D', marginTop: 6 }}>
          {nextLevel
            ? `${level.xpRemaining.toLocaleString()} XP to ${nextLevel.name}`
            : 'Eternal Seeker — highest level reached'}
        </p>
        <div style={{ display: 'flex', gap: 12, marginTop: 12 }}>
          <div style={statBox}>
            <span style={statLabel}>TODAY'S XP</span>
            <strong style={statValue}>{progress.today_xp ?? 0}</strong>
          </div>
          <div style={statBox}>
            <span style={statLabel}>STREAK</span>
            <strong style={statValue}>{progress.current_streak} days</strong>
          </div>
          <div style={statBox}>
            <span style={statLabel}>BEST STREAK</span>
            <strong style={statValue}>{progress.longest_streak} days</strong>
          </div>
        </div>
      </section>

      {/* ── Today's completion ── */}
      <section className="sadhana-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <h3 style={{ fontSize: 'var(--font-secondary)', color: '#EAB351', margin: 0 }}>Today's Sadhana</h3>
          <span style={{
            fontSize: 'var(--font-meta)', fontWeight: 700, color: isDailyComplete ? '#8fba5a' : '#D4A85F',
            background: isDailyComplete ? 'rgba(143,186,90,0.12)' : 'rgba(212,168,95,0.1)',
            borderRadius: 20, padding: '2px 10px',
          }}>
            {dailyPct}% {isDailyComplete ? '✓' : ''}
          </span>
        </div>
        <progress
          aria-label="Daily Sadhana completion"
          max={100}
          value={dailyPct}
          style={{ width: '100%', height: 5, accentColor: isDailyComplete ? '#8fba5a' : '#D4A85F', marginBottom: 10 }}
        />
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 7 }}>
          {(['meditation', 'japa', 'mantra', 'gratitude'] as const).map(p => (
            <li key={p} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 'var(--font-caption)', color: todayDone[p] ? '#F0D6A4' : '#A6834D' }}>
                {todayDone[p] ? '✦' : '◇'} {PRACTICE_LABELS[p]}
              </span>
              <span style={{ fontSize: 'var(--font-meta)', color: todayDone[p] ? '#8fba5a' : '#6b5a3e' }}>
                {todayDone[p]
                  ? `+${PRACTICE_XP[p]} XP · ${Math.round(PRACTICE_WEIGHTS[p] * 100)}%`
                  : PRACTICE_CONFIRMED[p]
                    ? `${Math.round(PRACTICE_WEIGHTS[p] * 100)}% weight`
                    : `${Math.round(PRACTICE_WEIGHTS[p] * 100)}% · XP pending`}
              </span>
            </li>
          ))}
        </ul>
        <p className="sadhana-footnote" style={{ marginTop: 8 }}>
          {isDailyComplete
            ? 'Daily Sadhana complete. Well done.'
            : `Reach ${Math.round(DAILY_COMPLETION_THRESHOLD * 100)}% weighted completion to count the day.`}
        </p>
        <p className="sadhana-footnote" style={{ marginTop: 4 }}>
          Meditation and Japa XP are server-confirmed. Mantra and Gratitude XP are pending server-side verification.
        </p>
      </section>

      {/* ── Lifetime totals ── */}
      <section className="sadhana-panel">
        <h3 style={{ fontSize: 'var(--font-secondary)', color: '#EAB351', margin: '0 0 10px' }}>Lifetime Practice</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {[
            { label: 'Meditation sessions', value: progress.total_meditation_sessions },
            { label: 'Meditation minutes', value: progress.total_meditation_minutes },
            { label: 'Japa count', value: progress.total_japa_count },
            { label: 'Mantra sessions', value: progress.total_mantra_sessions },
            { label: 'Gratitude entries', value: progress.total_gratitude_entries },
            { label: 'Highest level', value: progress.highest_level },
          ].map(({ label, value }) => (
            <div key={label} style={statBox}>
              <span style={statLabel}>{label.toUpperCase()}</span>
              <strong style={statValue}>{(value ?? 0).toLocaleString()}</strong>
            </div>
          ))}
        </div>
      </section>

    </div>
  );
}

const statBox: React.CSSProperties = {
  flex: 1,
  background: 'rgba(212,168,95,0.06)',
  border: '1px solid rgba(212,168,95,0.14)',
  borderRadius: 10,
  padding: '8px 10px',
  minWidth: 0,
};
const statLabel: React.CSSProperties = {
  display: 'block',
  fontSize: 'var(--font-meta)',
  letterSpacing: '0.1em',
  color: '#A6834D',
  marginBottom: 3,
};
const statValue: React.CSSProperties = {
  display: 'block',
  fontSize: 'var(--font-body)',
  color: '#F0D6A4',
  fontWeight: 700,
};
