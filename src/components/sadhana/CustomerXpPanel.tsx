import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { customerXp, retryCustomerXp } from '../../services/customerXp';
import type { CustomerXpSummary } from '../../../server/sadhanaXp/summary';

const names: Record<string, string> = { meditation: 'Meditation', japa: 'Japa', mantra: 'Mantra', gratitude: 'Gratitude', sadhana: 'Daily Sadhana' };
export function CustomerXpContent({ summary }: { summary: CustomerXpSummary }) {
  if (!summary.available || !summary.level || !summary.daily) return <p role="status" className="sadhana-notice">{summary.reason || 'Confirmed XP is temporarily unavailable.'}</p>;
  const { level, daily } = summary;
  return <section aria-label="Your confirmed XP" className="customer-xp">
    <article className="sadhana-panel sadhana-level"><span className="sadhana-eyebrow">LEVEL {level.number}</span><h2>{level.name}</h2>
      <p><strong>{summary.totalXp?.toLocaleString()} XP</strong> earned</p>
      <progress aria-label="XP toward next level" max={100} value={level.progressPercent}/>
      <p>{level.nextName ? `${level.remainingXp.toLocaleString()} XP to ${level.nextName}` : 'Your journey continues at Level 10.'}</p>
    </article>
    <article className="sadhana-panel"><h3>Today's Sadhana · {daily.completionPercent}%</h3>
      <progress aria-label="Daily Sadhana completion" max={100} value={daily.completionPercent}/>
      <ul className="customer-xp-activities">{(['meditation', 'japa', 'mantra', 'gratitude'] as const).map(category => <li key={category}>{daily[category] ? '✓' : '○'} {names[category]} · {daily[category] ? 'Complete' : 'Not yet confirmed'}</li>)}</ul>
      <p className="sadhana-footnote">{daily.complete ? 'Your daily Sadhana is complete.' : 'Reach 60% to complete your daily Sadhana.'} Scripture reading is tracked separately.</p>
    </article>
    <div className="unified-streaks">{summary.streaks?.map(streak => <article className="sadhana-panel" key={streak.category}><span>{names[streak.category] ?? streak.category}</span><strong>{streak.current} days</strong><small>Longest: {streak.longest} days</small></article>)}</div>
    <article className="sadhana-panel"><h3>Achievements</h3>{summary.achievements?.length ? <ul>{summary.achievements.map(item => <li key={item.id}>{item.name} <time dateTime={item.unlockedAt}>{new Date(item.unlockedAt).toLocaleDateString(undefined, { timeZone: summary.timezone })}</time></li>)}</ul> : <p>Your earned achievements will appear here.</p>}</article>
    <article className="sadhana-panel"><h3>Recent XP</h3>{summary.recent?.length ? <ul className="customer-xp-history">{summary.recent.map(item => <li key={item.id}><span>{names[item.category ?? ''] ?? (item.kind === 'opening' ? 'Reconciled history' : 'XP adjustment')}<small>{new Date(item.createdAt).toLocaleDateString(undefined, { timeZone: summary.timezone })}</small></span><strong>{item.xp >= 0 ? '+' : ''}{item.xp} XP</strong></li>)}</ul> : <p>No XP transactions yet.</p>}</article>
  </section>;
}

export function CustomerXpPanel() {
  const [state, setState] = useState<{ uid: string | null; summary: CustomerXpSummary | null; message: string }>({ uid: null, summary: null, message: 'Loading your XP…' });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let generation = 0, disposed = false;
    const refresh = async (sessionUid?: string | null) => {
      const current = ++generation;
      let uid = sessionUid;
      if (uid === undefined) {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) {
          if (!disposed && current === generation) setState({ uid: null, summary: null, message: 'Your sign-in could not be restored.' });
          return;
        }
        uid = session?.user.id ?? null;
      }
      setState({ uid, summary: null, message: uid ? 'Loading your XP…' : 'Sign in to see your XP.' });
      if (!uid) return;
      try {
        const summary = await customerXp.summary();
        if (!disposed && current === generation) setState({ uid, summary, message: '' });
      } catch {
        if (!disposed && current === generation) setState({ uid, summary: null, message: 'XP is temporarily unavailable. Your saved practices are unchanged.' });
      }
    };
    void refresh();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      queueMicrotask(() => { if (!disposed) void refresh(session?.user.id ?? null); });
    });
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('customer-xp-progress', visible);
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    const timer = window.setInterval(visible, 60000);
    return () => { disposed = true; generation++; subscription.unsubscribe(); window.clearInterval(timer); window.removeEventListener('customer-xp-progress', visible); window.removeEventListener('focus', visible); document.removeEventListener('visibilitychange', visible); };
  }, [revision]);
  return <><div className="customer-xp-content">{state.summary ? <CustomerXpContent summary={state.summary}/> : <p className="sadhana-notice" role="status">{state.message}</p>}</div>
    {state.uid && <button className="sadhana-link-button" onClick={async () => { await retryCustomerXp(state.uid!); setRevision(value => value + 1); }}>Refresh XP and check pending practices</button>}</>;
}
