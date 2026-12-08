import React from 'react';
import { Flame, Flower2, Sparkles, Heart, BookOpen } from 'lucide-react';
import { useSpiritualProgress } from '../../hooks/useSpiritualProgress';
import { useStreakEngine } from '../../hooks/useStreakEngine';
import { PRACTICE_WEIGHTS, DAILY_COMPLETION_THRESHOLD } from '../../services/sadhana/progressConfig';

const PRACTICE_LABELS = {
  meditation: 'Meditation',
  japa: 'Japa',
  mantra: 'Mantra',
  gratitude: 'Gratitude',
} as const;

const PRACTICE_ICONS = {
  meditation: Flower2,
  japa: Sparkles,
  mantra: Flame,
  gratitude: Heart,
} as const;

export function SpiritualGrowthPanel() {
  const { loading, error, progress, uid } = useSpiritualProgress();
  const { streaks } = useStreakEngine();

  if (!uid) return (
    <section className="sadhana-panel" style={{ textAlign: 'center', padding: '20px 16px' }}>
      <p className="sadhana-footnote">Sign in to view your spiritual journey.</p>
    </section>
  );

  if (loading) return (
    <section className="sadhana-panel" style={{ textAlign: 'center', padding: '20px 16px' }}>
      <p className="sadhana-footnote" role="status">Loading your practice…</p>
    </section>
  );

  if (error) return (
    <section className="sadhana-panel" style={{ textAlign: 'center', padding: '20px 16px' }}>
      <p className="sadhana-notice" role="alert">{error}</p>
    </section>
  );

  if (!progress) return (
    <section className="sadhana-panel" style={{ textAlign: 'center', padding: '20px 16px' }}>
      <p className="sadhana-footnote">Complete your first practice to begin your journey.</p>
    </section>
  );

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

      {/* ── Streak card (from centralized streak engine) ── */}
      <section className="sadhana-panel sadhana-level">
        <span className="sadhana-eyebrow">YOUR SPIRITUAL CONSISTENCY</span>
        <h2 style={{ margin: '4px 0 8px', fontSize: 20, color: '#F2C377' }}>Daily Sadhana</h2>
        <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
          {(['sadhana','meditation','japa','mantra','gratitude'] as const).map(cat => {
            const labels: Record<string,string> = { sadhana:'SADHANA', meditation:'MEDITATION', japa:'JAPA', mantra:'MANTRA', gratitude:'GRATITUDE' };
            const val = streaks?.[cat]?.current ?? progress.current_streak;
            return (
              <div key={cat} style={statBox}>
                <span style={statLabel}>{labels[cat]}</span>
                <strong style={statValue}>{val} days</strong>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Today's completion ── */}
      <section className="sadhana-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <h3 style={{ fontSize: 'var(--font-secondary)', color: '#EAB351', margin: 0 }}>Today's Sadhana</h3>
          <span style={{
            fontSize: 'var(--font-meta)', fontWeight: 700,
            color: isDailyComplete ? '#8fba5a' : '#D4A85F',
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
          {(['meditation', 'japa', 'mantra', 'gratitude'] as const).map(p => {
            const Icon = PRACTICE_ICONS[p];
            return (
              <li key={p} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 'var(--font-caption)', color: todayDone[p] ? '#F0D6A4' : '#A6834D', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Icon size={13} /> {PRACTICE_LABELS[p]}
                </span>
                <span style={{ fontSize: 'var(--font-meta)', color: todayDone[p] ? '#8fba5a' : '#6b5a3e' }}>
                  {todayDone[p] ? `✦ ${Math.round(PRACTICE_WEIGHTS[p] * 100)}% complete` : `${Math.round(PRACTICE_WEIGHTS[p] * 100)}% weight`}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="sadhana-footnote" style={{ marginTop: 8 }}>
          {isDailyComplete
            ? 'Daily Sadhana complete. Well done.'
            : `Reach ${Math.round(DAILY_COMPLETION_THRESHOLD * 100)}% weighted completion to count the day.`}
        </p>
      </section>

      {/* ── Lifetime practice totals ── */}
      <section className="sadhana-panel">
        <h3 style={{ fontSize: 'var(--font-secondary)', color: '#EAB351', margin: '0 0 10px' }}>Lifetime Practice</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {[
            { label: 'Meditation sessions', value: progress.total_meditation_sessions, Icon: Flower2 },
            { label: 'Meditation minutes', value: progress.total_meditation_minutes, Icon: Flower2 },
            { label: 'Japa repetitions', value: progress.total_japa_count, Icon: Sparkles },
            { label: 'Mantra sessions', value: progress.total_mantra_sessions, Icon: Flame },
            { label: 'Audio minutes', value: progress.total_audio_minutes, Icon: Flame },
            { label: 'Gratitude entries', value: progress.total_gratitude_entries, Icon: Heart },
          ].map(({ label, value, Icon }) => (
            <div key={label} style={statBox}>
              <span style={statLabel}><Icon size={10} style={{ display: 'inline', marginRight: 3 }}/>{label.toUpperCase()}</span>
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
