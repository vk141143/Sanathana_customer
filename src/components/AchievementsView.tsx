import React from 'react';
import {
  Flame, Flower2, Sparkles, Heart, BookOpen, Music,
  LockKeyhole, ChevronRight,
} from 'lucide-react';
import type { NavTab } from '../types';
import { SadhanaHeading } from './sadhana/SadhanaVisuals';
import { useStreakEngine } from '../hooks/useStreakEngine';
import { MILESTONE_DEFINITIONS } from '../services/milestoneConfig';
import type { StreakCategory, StreakResult } from '../services/streakEngine';

// ── Icon map ──────────────────────────────────────────────────────────────────
const ICON_MAP: Record<string, React.ElementType> = {
  flame: Flame, flower: Flower2, sparkles: Sparkles,
  heart: Heart, book: BookOpen, music: Music,
};
function MilestoneIcon({ icon, size = 20 }: { icon: string; size?: number }) {
  const Icon = ICON_MAP[icon] ?? Flame;
  return <Icon size={size} />;
}

// ── Category display config ───────────────────────────────────────────────────
const CATEGORIES: { key: StreakCategory; label: string; Icon: React.ElementType }[] = [
  { key: 'sadhana',          label: 'Daily Sadhana',    Icon: Flame    },
  { key: 'meditation',       label: 'Meditation',       Icon: Flower2  },
  { key: 'japa',             label: 'Japa',             Icon: Sparkles },
  { key: 'mantra',           label: 'Mantra',           Icon: Flame    },
  { key: 'gratitude',        label: 'Gratitude',        Icon: Heart    },
  { key: 'scripture_reading',label: 'Scripture Reading',Icon: BookOpen },
  { key: 'chant',            label: 'Chant',            Icon: Music    },
];

// ── Streak card ───────────────────────────────────────────────────────────────
function StreakCard({ result, label, Icon }: {
  result: StreakResult;
  label: string;
  Icon: React.ElementType;
}) {
  const pct = result.milestoneProgress;
  return (
    <article className="sadhana-panel" style={{ padding: '14px 16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <span style={{
          display: 'grid', placeItems: 'center', width: 36, height: 36,
          borderRadius: '50%', background: 'rgba(212,175,55,0.1)',
          border: '1px solid rgba(212,175,55,0.2)', color: '#E5BD79', flexShrink: 0,
        }}><Icon size={17} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span className="sadhana-eyebrow">{label}</span>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 2 }}>
            <strong style={{ fontSize: 26, color: '#F2D18D', fontFamily: "'EB Garamond', Georgia, serif" }}>
              {result.current}
            </strong>
            <span style={{ fontSize: 'var(--font-meta)', color: '#B5A98A' }}>day streak</span>
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <span style={{ fontSize: 'var(--font-meta)', color: '#A6834D', display: 'block' }}>LONGEST</span>
          <strong style={{ fontSize: 'var(--font-body)', color: '#D4A85F' }}>{result.longest}</strong>
        </div>
      </div>
      {/* Progress to next milestone */}
      <div style={{ marginBottom: 6 }}>
        <progress
          aria-label={`Progress toward ${result.nextMilestone ?? 'max'}-day milestone`}
          max={100} value={pct}
          style={{ width: '100%', height: 3 }}
        />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--font-meta)', color: '#A6834D' }}>
        <span>{result.totalActiveDays} active days</span>
        <span>
          {result.nextMilestone
            ? `Next milestone: ${result.nextMilestone} days`
            : '✦ All milestones reached'}
        </span>
      </div>
    </article>
  );
}

// ── Achievement notification ──────────────────────────────────────────────────
function NewAchievementBanner({ code, title, description, icon, onDismiss }: {
  code: string; title: string; description: string; icon: string;
  onDismiss: (code: string) => void;
}) {
  return (
    <div role="alert" style={{
      display: 'flex', alignItems: 'center', gap: 12,
      padding: '12px 14px', marginBottom: 12,
      border: '1px solid rgba(212,175,55,0.5)',
      borderRadius: 14, background: 'rgba(212,175,55,0.08)',
      color: '#F2D18D',
    }}>
      <span style={{ fontSize: 22, flexShrink: 0 }}>✦</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <strong style={{ fontSize: 'var(--font-secondary)', display: 'block' }}>{title}</strong>
        <span style={{ fontSize: 'var(--font-meta)', color: '#C4A96A' }}>{description}</span>
      </div>
      <button
        onClick={() => onDismiss(code)}
        aria-label="Dismiss"
        style={{ background: 'none', border: 'none', color: '#A6834D', fontSize: 18, padding: 4, cursor: 'pointer' }}
      >×</button>
    </div>
  );
}

// ── Main view ─────────────────────────────────────────────────────────────────
export const AchievementsView: React.FC<{
  user: { name: string; avatar: string };
  onTabChange: (tab: NavTab) => void;
}> = ({ onTabChange }) => {
  const { status, error, streaks, persistedAchievements, newlyUnlocked, dismissNew } = useStreakEngine();
  const persistedCodes = new Set(persistedAchievements.map(a => a.milestone_code));

  return (
    <main className="sadhana-page sadhana-inner-page">
      <SadhanaHeading
        title="Sacred Milestones"
        subtitle="Every step brings you closer."
        onBack={() => onTabChange('sadhana')}
      />

      {/* Newly unlocked notifications */}
      {newlyUnlocked.map(({ definition }) => (
        <NewAchievementBanner
          key={definition.code}
          code={definition.code}
          title={definition.title}
          description={definition.description}
          icon={definition.icon}
          onDismiss={dismissNew}
        />
      ))}

      {status === 'loading' && (
        <p role="status" className="sadhana-footnote" style={{ textAlign: 'center', padding: '20px 0' }}>
          Loading your practice history…
        </p>
      )}
      {error && (
        <div className="sadhana-notice" role="alert">{error}</div>
      )}

      {/* ── Per-category streaks ── */}
      {streaks && (
        <>
          <div className="sadhana-section-title">
            <h2>Practice streaks</h2>
            <span>CURRENT DAY STREAKS</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 28 }}>
            {CATEGORIES.map(({ key, label, Icon }) => (
              <StreakCard key={key} result={streaks[key]} label={label} Icon={Icon} />
            ))}
          </div>
        </>
      )}

      {/* ── Milestones by category ── */}
      {streaks && CATEGORIES.map(({ key, label }) => {
        const streak = streaks[key].current;
        const defs = MILESTONE_DEFINITIONS.filter(m => m.category === key && m.active);
        if (!defs.length) return null;
        return (
          <section key={key} style={{ marginBottom: 28 }}>
            <div className="sadhana-section-title">
              <h2>{label}</h2>
              <span>MILESTONES</span>
            </div>
            <div className="sadhana-badges">
              {defs.map(m => {
                const unlocked = m.requiredStreak <= streak || persistedCodes.has(m.code);
                const persisted = persistedAchievements.find(a => a.milestone_code === m.code);
                return (
                  <article
                    key={m.code}
                    className={`sadhana-panel sadhana-badge ${unlocked ? 'is-unlocked' : 'is-locked'}`}
                  >
                    {unlocked
                      ? <MilestoneIcon icon={m.icon} size={24} />
                      : <LockKeyhole size={24} />}
                    <h3>{m.title}</h3>
                    <p>{m.description}</p>
                    <span style={{ fontSize: 'var(--font-meta)', letterSpacing: '0.08em', marginTop: 4, color: unlocked ? '#8fba5a' : '#6b5a3e' }}>
                      {unlocked
                        ? `✦ ACHIEVED${persisted ? ` · ${new Date(persisted.achieved_at).toLocaleDateString()}` : ''}`
                        : `${m.requiredStreak} days required`}
                    </span>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}

      <p className="sadhana-closing">The journey is its own blessing.</p>
    </main>
  );
};
