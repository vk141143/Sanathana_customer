import React, { useEffect, useRef, useState } from 'react';
import { fetchMeditationBellSounds, type MeditationTrack } from '../../lib/meditationLibrary';
import { SilentCountdown } from './silentCountdown';

type SilentPhase = 'instructions' | 'settings' | 'active' | 'complete';

function guidanceSections(track: MeditationTrack) {
  const script = (track.guidance_script ?? '').trim();
  if (!script) return [{ title: track.guidance_title || track.title, body: '' }];
  const sections: Array<{ title: string; body: string }> = [];
  let current = { title: track.guidance_title || track.title, body: '' };
  for (const line of script.split(/\r?\n/)) {
    const heading = line.match(/^#{1,3}\s+(.+)$/);
    if (heading) {
      if (current.body.trim()) sections.push(current);
      current = { title: heading[1], body: '' };
    } else {
      current.body += `${line}\n`;
    }
  }
  if (current.body.trim() || !sections.length) sections.push(current);
  return sections;
}

function Guidance({ script }: { script: string }) {
  return <div className="silent-guidance-text">
    {script.trim().split(/\n\s*\n/).map((paragraph, index) =>
      <p key={index}>{paragraph.trim()}</p>)}
  </div>;
}

export function SilentMeditation({
  track,
  onBack,
  onHome,
}: {
  track: MeditationTrack;
  onBack: () => void;
  onHome?: () => void;
}) {
  const options = (track.timer_options_minutes ?? []).filter(value => [5, 10, 15, 20, 30].includes(value));
  const initialMinutes = options.includes(track.default_timer_minutes ?? 0)
    ? track.default_timer_minutes!
    : options.includes(track.suggested_duration_minutes ?? 0)
      ? track.suggested_duration_minutes!
      : options[0] ?? track.suggested_duration_minutes ?? 10;

  const [phase, setPhase] = useState<SilentPhase>('instructions');
  const [minutes, setMinutes] = useState(initialMinutes);
  const clock = useRef(new SilentCountdown());
  const [seconds, setSeconds] = useState(initialMinutes * 60);
  const [timerState, setTimerState] = useState<'idle' | 'running' | 'paused' | 'complete' | 'stopped'>('idle');
  const [bellAvailable, setBellAvailable] = useState(false);
  const [endBellEnabled, setEndBellEnabled] = useState(false);
  const [bellNotice, setBellNotice] = useState('');
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [sectionIndex, setSectionIndex] = useState(0);
  const bell = useRef<HTMLAudioElement | null>(null);
  const sounded = useRef(false);
  const sections = guidanceSections(track);

  const sync = () => {
    setSeconds(clock.current.tick());
    setTimerState(clock.current.state);
  };

  useEffect(() => {
    let active = true;
    if (track.timer_enabled && track.completion_bell_enabled && track.completion_bell_id) {
      fetchMeditationBellSounds()
        .then(bells => {
          if (!active) return;
          const selected = bells.find(item => item.id === track.completion_bell_id);
          if (selected) {
            bell.current = new Audio(selected.audio_url);
            bell.current.preload = 'auto';
            setBellAvailable(true);
            setEndBellEnabled(true);
          } else {
            setBellNotice('The selected completion bell is unavailable. This session will finish silently.');
          }
        })
        .catch(() => {
          if (active) setBellNotice('The completion bell could not be loaded. This session will finish silently.');
        });
    }
    return () => {
      active = false;
      clock.current.stop();
      bell.current?.pause();
      bell.current = null;
    };
  }, [track.id, track.timer_enabled, track.completion_bell_enabled, track.completion_bell_id]);

  useEffect(() => {
    if (phase !== 'active' || timerState !== 'running') return;
    const tick = () => sync();
    const interval = window.setInterval(tick, 250);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('pageshow', tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('pageshow', tick);
    };
  }, [phase, timerState]);

  useEffect(() => {
    if (phase !== 'active' || timerState !== 'complete' || sounded.current) return;
    sounded.current = true;
    if (endBellEnabled && bell.current) {
      bell.current.currentTime = 0;
      void bell.current.play().catch(() => setBellNotice('Session complete. Your device could not play the bell.'));
    }
    setPhase('complete');
  }, [phase, timerState, endBellEnabled]);

  const start = () => {
    if (!track.timer_enabled) {
      sounded.current = false;
      setSeconds(0);
      setTimerState('complete');
      setPhase('complete');
      return;
    }
    if (!options.length || !options.includes(minutes)) return;
    sounded.current = false;
    setSeconds(minutes * 60);
    clock.current.start(minutes);
    sync();
    setPhase('active');
  };

  const cancel = () => {
    clock.current.stop();
    bell.current?.pause();
    sync();
    setCancelConfirm(false);
    setPhase('instructions');
  };

  const practiceAgain = () => {
    clock.current.stop();
    bell.current?.pause();
    sounded.current = false;
    setSeconds(minutes * 60);
    setTimerState('idle');
    setSectionIndex(0);
    setPhase('instructions');
  };

  const returnHome = () => {
    clock.current.stop();
    bell.current?.pause();
    if (onHome) onHome();
    else onBack();
  };

  if (phase === 'instructions') {
    const guidanceExists = Boolean(track.guidance_script?.trim());
    const section = sections[sectionIndex];
    return <section className="silent-meditation-page">
      <header className="meditation-screen-header">
        <button type="button" className="meditation-icon-button" aria-label="Go back" onClick={onBack}>←</button>
        <h1>Meditation Script</h1>
        <span className="meditation-header-spacer" />
      </header>
      <article className="meditation-script-card silent-guidance-card">
        <span className="meditation-script-ornament" aria-hidden="true">❋</span>
        <h1>{track.guidance_title || track.title}</h1>
        {guidanceExists
          ? <Guidance script={section?.body || section?.title || ''} />
          : <div className="silent-guidance-text"><p>Written guidance has not been added for this meditation yet.</p></div>}
      </article>
      {guidanceExists && sections.length > 1 && <div className="silent-guidance-navigation">
        <button type="button" aria-label="Previous guidance" disabled={sectionIndex <= 0} onClick={() => setSectionIndex(index => Math.max(0, index - 1))}>‹</button>
        <span>{sectionIndex + 1} of {sections.length}</span>
        <button type="button" aria-label="Next guidance" disabled={sectionIndex >= sections.length - 1} onClick={() => setSectionIndex(index => Math.min(sections.length - 1, index + 1))}>›</button>
      </div>}
      <footer className="silent-instructions-footer">
        {guidanceExists && <p>Suggested duration: {track.suggested_duration_minutes ?? initialMinutes} minutes</p>}
        {guidanceExists
          ? <button type="button" className="meditation-sheet-action silent-primary-action" onClick={() => setPhase('settings')}>Begin Meditation</button>
          : <button type="button" className="meditation-sheet-action silent-primary-action" onClick={onBack}>Back to Meditation Library</button>}
      </footer>
    </section>;
  }

  if (phase === 'settings') {
    return <section className="silent-meditation-page">
      <header className="meditation-screen-header">
        <button type="button" className="meditation-icon-button" aria-label="Go back" onClick={() => setPhase('instructions')}>←</button>
        <h1>Meditation Timer</h1>
        <span className="meditation-header-spacer" />
      </header>
      <div className="silent-settings">
        <p className="silent-selected-title">{track.title}</p>
        {track.timer_enabled && options.length ? <>
          <div className="silent-timer-ring" style={{ '--timer-progress': '100%' } as React.CSSProperties}>
            <span>{minutes}:00</span>
          </div>
          <div className="meditation-duration-options" role="group" aria-label="Meditation duration">
            {options.map(option => <button type="button" key={option} aria-pressed={minutes === option} onClick={() => setMinutes(option)}>{option} min</button>)}
          </div>
          {bellAvailable && <label className="silent-setting-toggle">
            <span>End Bell</span>
            <input type="checkbox" checked={endBellEnabled} onChange={event => setEndBellEnabled(event.target.checked)} />
          </label>}
          {bellNotice && <p className="meditation-empty-state" role="status">{bellNotice}</p>}
          <button type="button" className="meditation-sheet-action silent-primary-action" onClick={start} disabled={!options.includes(minutes)}>Start Meditation</button>
        </> : <>
          <p className="meditation-empty-state">Timer settings are disabled for this meditation.</p>
          <button type="button" className="meditation-sheet-action silent-primary-action" onClick={start}>Finish Meditation</button>
        </>}
      </div>
    </section>;
  }

  if (phase === 'active') {
    const total = minutes * 60;
    const progress = total > 0 ? Math.min(100, (seconds / total) * 100) : 0;
    return <section className="silent-meditation-page silent-active-page">
      <header className="meditation-screen-header">
        <button type="button" className="meditation-icon-button" aria-label="Cancel meditation" onClick={() => setCancelConfirm(true)}>×</button>
        <h1>{track.title}</h1>
        <span className="meditation-header-spacer" />
      </header>
      <div className="silent-active-content">
        <div className="silent-timer-ring silent-timer-ring-active" style={{ '--timer-progress': `${progress}%` } as React.CSSProperties}>
          <span role="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
        </div>
        <p>{track.guidance_title || track.title}</p>
        <div className="silent-active-actions">
          <button type="button" onClick={() => {
            if (timerState === 'running') {
              clock.current.pause();
            } else {
              clock.current.resume();
            }
            sync();
          }}>
            {timerState === 'running' ? 'Pause' : 'Resume'}
          </button>
          <button type="button" onClick={() => setCancelConfirm(true)}>Cancel</button>
        </div>
      </div>
      {cancelConfirm && <div className="meditation-overlay" role="presentation">
        <section className="meditation-sheet" role="dialog" aria-modal="true" aria-label="Cancel meditation">
          <h2>Cancel meditation?</h2>
          <p>Your current timer will stop and this session will not be marked complete.</p>
          <div className="silent-confirm-actions">
            <button type="button" onClick={() => setCancelConfirm(false)}>Keep Meditating</button>
            <button type="button" className="silent-primary-action" onClick={cancel}>Cancel Session</button>
          </div>
        </section>
      </div>}
    </section>;
  }

  return <section className="silent-meditation-page silent-complete-page">
    <header className="meditation-screen-header">
      <span className="meditation-header-spacer" />
      <h1>Meditation Complete</h1>
      <span className="meditation-header-spacer" />
    </header>
    <div className="silent-complete-art"><span aria-hidden="true">❋</span></div>
    <div className="silent-complete-copy">
      <h2>Meditation Complete</h2>
      <p>You've completed your meditation.</p>
      {track.timer_enabled && minutes > 0 && <strong>{minutes} minutes completed</strong>}
    </div>
    {bellNotice && <p className="meditation-empty-state" role="status">{bellNotice}</p>}
    <div className="silent-complete-actions">
      <button type="button" className="meditation-sheet-action silent-primary-action" onClick={returnHome}>Return to Meditation</button>
      <button type="button" className="meditation-sheet-action" onClick={practiceAgain}>Practice Again</button>
    </div>
  </section>;
}
