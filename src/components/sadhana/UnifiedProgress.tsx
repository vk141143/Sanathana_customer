import { ContentSkeleton } from '../ContentSkeleton';
import React, { useEffect, useRef, useState } from 'react';
import { categories, type CompletionSource, type ProgressSnapshot } from '../../services/sadhana/integration/contracts';
import { sourceKey } from '../../services/sadhana/integration/client';
import { submissionPresentation } from '../../services/sadhana/integration/adapters';
import { dateInTimezone, shiftCalendarDate } from '../../services/sadhana/integration/timezone';
import { useUnifiedSadhana } from './UnifiedSadhanaContext';
import { useAndroidBackHandler } from '../../lib/androidBack';

const labels = { meditation: 'Meditation', japa: 'Japa', mantra: 'Mantra', gratitude: 'Gratitude', scripture_reading: 'Scripture Reading', sadhana: 'Daily Sadhana', visit: 'App visits' };
export function IntegrationNotice() {
  const { client } = useUnifiedSadhana();
  if (client.configured) return null;
  return <p role="status" className="sadhana-footnote">Unified progress confirmation is not available yet. Existing saved practice and progress remain available.</p>;
}
export function CompletionFeedback({ source, ownerUid }: { source: CompletionSource; ownerUid: string }) {
  const { client, submissions } = useUnifiedSadhana();
  const state = submissions[sourceKey(source)];
  if (!state) return null;
  const view = submissionPresentation(state);
  const retryable = client.configured && (state.status === 'unavailable' || state.status === 'waiting' && !state.exhausted);
  return <div className="sadhana-notice" role={view.kind === 'rejected' ? 'alert' : 'status'}>
    <p>{view.message}</p>
    {retryable && <button onClick={() => void client.retry(source, ownerUid)}>Check confirmation</button>}
  </div>;
}
function ProgressUnavailable() {
  const { status, client } = useUnifiedSadhana();
  if (status === 'loading') return <ContentSkeleton />;
  return <div className="sadhana-notice" role="status"><p>{status === 'signed_out' ? 'Sign in to view your saved progress.' : 'Confirmed progress is temporarily unavailable. Your saved history is unchanged.'}</p>
    {status !== 'signed_out' && <button onClick={() => void client.refresh()}>Retry</button>}</div>;
}
export function ConfirmedConsistencyCard({ snapshot }: { snapshot: ProgressSnapshot }) {
  const sadhanaStreak = snapshot.streaks.find(item => item.kind === 'sadhana');
  return <section className="sadhana-panel sadhana-level">
    <span className="sadhana-eyebrow">YOUR SPIRITUAL CONSISTENCY</span>
    <h2>Daily Sadhana</h2>
    <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
      <div style={{ flex: 1, background: 'rgba(212,168,95,0.06)', border: '1px solid rgba(212,168,95,0.14)', borderRadius: 10, padding: '8px 10px' }}>
        <span style={{ display: 'block', fontSize: 'var(--font-meta)', letterSpacing: '0.1em', color: '#A6834D', marginBottom: 3 }}>CURRENT STREAK</span>
        <strong style={{ display: 'block', fontSize: 'var(--font-body)', color: '#F0D6A4', fontWeight: 700 }}>{sadhanaStreak?.current ?? 0} days</strong>
      </div>
      <div style={{ flex: 1, background: 'rgba(212,168,95,0.06)', border: '1px solid rgba(212,168,95,0.14)', borderRadius: 10, padding: '8px 10px' }}>
        <span style={{ display: 'block', fontSize: 'var(--font-meta)', letterSpacing: '0.1em', color: '#A6834D', marginBottom: 3 }}>LONGEST STREAK</span>
        <strong style={{ display: 'block', fontSize: 'var(--font-body)', color: '#F0D6A4', fontWeight: 700 }}>{sadhanaStreak?.longest ?? 0} days</strong>
      </div>
      <div style={{ flex: 1, background: 'rgba(212,168,95,0.06)', border: '1px solid rgba(212,168,95,0.14)', borderRadius: 10, padding: '8px 10px' }}>
        <span style={{ display: 'block', fontSize: 'var(--font-meta)', letterSpacing: '0.1em', color: '#A6834D', marginBottom: 3 }}>CONSISTENCY</span>
        <strong style={{ display: 'block', fontSize: 'var(--font-body)', color: '#F0D6A4', fontWeight: 700 }}>{snapshot.consistencyDays} days</strong>
      </div>
    </div>
  </section>;
}
export function ConfirmedOverview() {
  const { snapshot, status } = useUnifiedSadhana();
  if (status !== 'ready' || !snapshot) return <ProgressUnavailable/>;
  const today = dateInTimezone(snapshot.asOf, snapshot.timezone);
  const day = snapshot.daily.find(item => item.date === today);
  return <section aria-label="Confirmed Sadhana progress">
    <div className="sadhana-metrics"><article className="sadhana-panel"><span>Today's completion</span><strong>{day ? `${day.completionPercent}%` : '—'}</strong></article>
      <article className="sadhana-panel"><span>Practice minutes today</span><strong>{day?.practiceMinutes ?? '—'}</strong></article></div>
    <ConfirmedConsistencyCard snapshot={snapshot}/>
    <div className="sadhana-section-title"><h2>Keep the sacred flame</h2><span>CONFIRMED DAY STREAKS</span></div>
    <div className="unified-streaks">{(['sadhana', ...categories] as const).map(kind => {
      const streak = snapshot.streaks.find(item => item.kind === kind);
      return <article className="sadhana-panel" key={kind}><span>{labels[kind]}</span><strong>{streak?.current ?? '—'}</strong><small>Longest: {streak?.longest ?? '—'}</small></article>;
    })}</div><p className="sadhana-footnote">Practice dates use {snapshot.timezone}. Scripture Reading is tracked separately from daily weighted completion.</p>
    {snapshot.achievements.length > 0 && <p className="sadhana-footnote">Latest milestone: {[...snapshot.achievements].sort((a, b) => b.unlockedAt.localeCompare(a.unlockedAt))[0].name}</p>}
  </section>;
}
export function ConfirmedMilestones() {
  const { snapshot, status } = useUnifiedSadhana();
  if (status !== 'ready' || !snapshot) return <ProgressUnavailable/>;
  return <><ConfirmedConsistencyCard snapshot={snapshot}/>
    <div className="sadhana-section-title" style={{ marginTop: 20 }}><h2>Spiritual Milestones</h2><span>YOUR JOURNEY</span></div>
    {!snapshot.achievements.length && <p className="sadhana-footnote">Your first milestone is ahead. Keep practising.</p>}
    <div className="sadhana-badges">{snapshot.achievements.map(item => <article className="sadhana-panel sadhana-badge is-unlocked" key={item.id}><span aria-hidden="true">✦</span><h3>{item.name}</h3><p>{item.description}</p><time dateTime={item.unlockedAt}>{dateInTimezone(item.unlockedAt, snapshot.timezone)}</time><p>{item.consistencyDaysAtUnlock} consistency days · {item.averagePercentAtUnlock}% average</p></article>)}</div></>;
}
export function ConfirmedJourney({ onBack }: { onBack: () => void }) {
  const { client, snapshot, status } = useUnifiedSadhana();
  const [period, setPeriod] = useState<1 | 7 | 30>(7), [revision, setRevision] = useState(0);
  const [result, setResult] = useState<ProgressSnapshot | null>(null), [loading, setLoading] = useState(false);
  const through = snapshot ? dateInTimezone(snapshot.asOf, snapshot.timezone) : null;
  const from = through ? shiftCalendarDate(through, 1 - period) : null;
  useEffect(() => {
    let active = true; setResult(null);
    if (!from || !through || status !== 'ready') { setLoading(false); return; }
    setLoading(true);
    client.readPeriod({ from, through }).then(value => { if (active) { setResult(value.status === 'available' ? value.snapshot : null); setLoading(false); } });
    return () => { active = false; };
  }, [client, from, through, status, snapshot?.firebaseUid, snapshot?.revision, revision]);
  const rows = result?.daily.filter(day => day.date >= from! && day.date <= through!) ?? [];
  return <main className="sadhana-page sadhana-inner-page"><header className="sadhana-heading"><button onClick={onBack} aria-label="Back">‹</button><div><h1>My Progress</h1><p>Your confirmed practice history</p></div></header>
    <div className="sadhana-segments" aria-label="Progress period">{([['Daily', 1], ['Weekly', 7], ['Monthly', 30]] as const).map(([label, days]) => <button key={label} aria-pressed={period === days} onClick={() => setPeriod(days)}>{label}</button>)}</div>
    {status !== 'ready' ? <ProgressUnavailable/> : loading ? <p role="status">Loading confirmed history…</p> : !result ? <div className="sadhana-notice" role="status">History is temporarily unavailable.<button onClick={() => setRevision(v => v + 1)}>Retry</button></div> : <>
      <div className="sadhana-metrics">{[['Completed days', rows.filter(day => day.complete).length], ['Practice minutes', rows.reduce((sum, day) => sum + day.practiceMinutes, 0)], ['Consistency days', result.consistencyDays], ['Average completion', `${result.averageCompletionPercent}%`]].map(([label, value]) => <article className="sadhana-panel" key={label}><span>{label}</span><strong>{typeof value === 'number' ? Number(value).toLocaleString() : value}</strong></article>)}</div>
      {!rows.length ? <p>No confirmed activity is available in this period.</p> : <div className="unified-table"><table><caption>{from} through {through} · {result.timezone}</caption><thead><tr><th>Date</th><th>Completion</th><th>Minutes</th><th>Practices</th></tr></thead><tbody>{rows.map(day => <tr key={day.date}><td>{day.date}</td><td>{day.completionPercent}%</td><td>{day.practiceMinutes}</td><td>{categories.filter(category => day.categories[category].complete).map(category => labels[category]).join(', ') || '—'}</td></tr>)}</tbody></table></div>}
      <p className="sadhana-footnote">Consistency average: {result.averageCompletionPercent}%. Missing history is not treated as a completed or missed day by this screen.</p>
    </>}
  </main>;
}

export function AchievementQueue() {
  const { client, presentations, presentationError } = useUnifiedSadhana();
  const item = presentations[0];
  const dialog = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!item) return;
    const prior = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; button.current?.focus(); setBusy(false);
    return () => { document.body.style.overflow = overflow; prior?.focus(); };
  }, [item?.id]);
  if (!item) return null;
  const acknowledge = async () => { if (busy) return; setBusy(true); await client.acknowledge(item.id); setBusy(false); };
  useAndroidBackHandler(() => {
    if (!item) return false;
    if (!busy) void acknowledge();
    return true;
  }, !!item, 900);
  const artwork = item.artworkReference && (/^https:\/\//.test(item.artworkReference) || /^\/(?!\/)/.test(item.artworkReference)) ? item.artworkReference : null;
  return <div className="unified-achievement-overlay"><div ref={dialog} className="unified-achievement" role="dialog" aria-modal="true" aria-labelledby="unlock-title" aria-describedby="unlock-description" tabIndex={-1} onKeyDown={event => {
    if (event.key === 'Tab') { event.preventDefault(); if (busy) dialog.current?.focus(); else button.current?.focus(); }
  }}><div className="unified-rays" aria-hidden="true"/>{artwork ? <img src={artwork} alt="" className="unified-emblem"/> : <span className="unified-emblem" aria-hidden="true">✦</span>}
    <span className="sadhana-eyebrow">A SPIRITUAL MILESTONE</span><h2 id="unlock-title">{item.name}</h2><p id="unlock-description">{item.description}</p>
    <p>{item.consistencyDaysAtUnlock} consistency days · {item.averagePercentAtUnlock}% average</p>
    {presentationError && <p role="alert">{presentationError}</p>}<button ref={button} className="sadhana-primary" disabled={busy} onClick={() => void acknowledge()}>{busy ? 'Saving…' : presentationError ? 'Retry and continue' : 'Continue'}</button>
  </div></div>;
}
