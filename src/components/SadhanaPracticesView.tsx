import { ContentSkeleton } from './ContentSkeleton';
import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { supabase } from '../lib/supabase';
import { resolveCanonicalCustomer } from '../lib/auth';
import { NavTab, ReadingProgress } from '../types';
import { ScriptureReader } from './ScriptureReader';
import { MeditationView } from './MeditationView';
import { SadhanaPracticeCard } from './sadhana/SadhanaPracticeCard';
import { JapaMalaVisualization } from './sadhana/JapaMalaVisualization';
import { resolvePracticeReading, type PracticeReading } from '../services/sadhana/practiceReading';
import {
  practiceSessionStore,
  restorePracticeProgress,
  type CustomerPracticeSession,
  type PracticeSessionProgress,
} from '../services/sadhana/practiceSessions';
import {
  fetchActiveSadhanaPractices,
  groupPracticesByCategory,
  getPracticePresentation,
  getPracticeCoverImage,
  getPracticeTarget,
  getRepetitionTarget,
  isCounterEnabled,
  isMalaCounterEnabled,
  isPracticeComplete,
  PRACTICE_CATEGORIES,
  PracticeCategory,
  PracticeRuntimeState,
  SadhanaPractice,
} from '../services/sadhana/practiceCatalog';
import { practiceImages } from './sadhana/SadhanaVisuals';
import { useUnifiedSadhana } from './sadhana/UnifiedSadhanaContext';
import { CompletionFeedback } from './sadhana/UnifiedProgress';
import type { ReadingUnit } from '../services/sadhana/integration/contracts';

interface SadhanaPracticesViewProps {
  dashboardIntro?: React.ReactNode;
  onPracticeReturn?: () => void;
  onOpenJournal?: () => void;
  onOpenSavedJapa?: () => void;
  onTabChange: (tab: NavTab) => void;
  onBack: () => void;
  preferredLanguage?: string;
  bookmarks?: string[];
  onToggleBookmark?: (id: string) => void;
  onReadingProgressChange?: (progress: ReadingProgress) => void;
}

const CATEGORY_LABELS: Record<PracticeCategory, string> = {
  meditation: 'Meditation',
  japa: 'Japa',
  mantra: 'Mantra',
  gratitude: 'Gratitude',
  scripture_reading: 'Scripture reading',
};
const EMPTY_RUNTIME_STATE: PracticeRuntimeState = {
  elapsedSeconds: 0,
  repetitions: 0,
  submittedEntries: 0,
  audioCompleted: false,
  manuallyCompleted: false,
};

function scriptureVerseRange(start: unknown, end: unknown): string | null {
  const first = typeof start === 'number' && Number.isFinite(start) ? start : null;
  const last = typeof end === 'number' && Number.isFinite(end) ? end : null;
  if (first !== null && last !== null) return `Verses ${first}–${last}`;
  if (first !== null) return `From verse ${first}`;
  if (last !== null) return `Through verse ${last}`;
  return null;
}

export const SadhanaPracticesView: React.FC<SadhanaPracticesViewProps> = ({
  dashboardIntro, onPracticeReturn, onOpenJournal, onOpenSavedJapa,
  onTabChange,
  onBack,
  preferredLanguage = 'en',
  onReadingProgressChange,
  bookmarks = [],
  onToggleBookmark,
}) => {
  const [practices, setPractices] = useState<SadhanaPractice[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(window.history.state?.sadhanaPractice ?? null);
  const [sessionStates, setSessionStates] = useState<Record<string, PracticeRuntimeState>>({});
  const hasEntered = React.useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNumber, setRetryNumber] = useState(0);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    const resolve = async () => {
      setSessionStates({});
      setPractices([]);
      try {
        const identity = await resolveCanonicalCustomer();
        if (alive) setSignedIn(identity !== null);
      } catch {
        if (alive) setSignedIn(false);
      }
    };
    void resolve();
    const unsubFirebase = onAuthStateChanged(auth, () => void resolve());
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
      setSessionStates({});
      setPractices([]);
      void resolve();
    });
    return () => { alive = false; unsubFirebase(); subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    const back = () => { setSelectedId(window.history.state?.sadhanaPractice ?? null); onPracticeReturn?.(); };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [onPracticeReturn]);
  const openPractice = (id: string) => {
    hasEntered.current = true;
    window.history.pushState({ ...window.history.state, tab: 'sadhana', sadhanaPractice: id }, '', '#sadhana');
    setSelectedId(id); window.scrollTo(0, 0);
  };
  const returnToPractices = () => {
    if (window.history.state?.sadhanaPractice) window.history.back();
    else { setSelectedId(null); onPracticeReturn?.(); }
  };

  useEffect(() => {
    let current = true;
    if (!signedIn) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    fetchActiveSadhanaPractices()
      .then(result => {
        if (current) setPractices(result);
      })
      .catch((cause: unknown) => {
        console.error('[Sadhana catalogue]', cause);
        if (current) setError('Practices are temporarily unavailable. Please try again.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, [retryNumber, signedIn]);

  const selectedPractice = useMemo(
    () => practices.find(practice => practice.id === selectedId) ?? null,
    [practices, selectedId],
  );
  const practicesByCategory = useMemo(() => groupPracticesByCategory(practices), [practices]);

  if (selectedPractice?.category === 'meditation') {
    return (
      <MeditationView
        initialPractice={selectedPractice}
        preferredLanguage={preferredLanguage}
        onBack={returnToPractices}
        onTabChange={onTabChange}
      />
    );
  }

  if (selectedPractice) {
    return (
      <PracticeSession
        key={selectedPractice.id}
        practice={selectedPractice}
        onOpenJournal={onOpenJournal}
        onOpenSavedJapa={onOpenSavedJapa}
        mantraOptions={practices.filter(item => item.category === selectedPractice.category)}
        onSelectMantra={openPractice}
        onRuntimeChange={runtime => setSessionStates(current => ({ ...current, [selectedPractice.id]: runtime }))}
        onReadingProgressChange={onReadingProgressChange}
        bookmarks={bookmarks} onToggleBookmark={onToggleBookmark}
        preferredLanguage={preferredLanguage}
        onBack={returnToPractices}
        onTabChange={onTabChange}
      />
    );
  }

  return (
    <main data-returning={hasEntered.current} className={`sadhana-page ${dashboardIntro ? 'sadhana-dashboard' : 'sadhana-inner-page'}`}>
      {dashboardIntro}
      <div className="sadhana-catalogue">
      {!dashboardIntro && <header className="flex items-center gap-3 mb-6">
        <button onClick={onBack} aria-label="Back to Sadhana tracker"
          className="w-9 h-9 rounded-full flex items-center justify-center"
          style={{ background: 'rgba(212,175,55,0.1)', border: '1px solid rgba(212,175,55,0.2)' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#D4AF37" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <div>
          <h1 className="font-cinzel text-xl font-bold tracking-widest" style={{ color: '#D4AF37' }}>
            Sacred Practice
          </h1>
          <p className="text-xs" style={{ color: '#B5A98A' }}>Practices curated for your journey</p>
        </div>
      </header>}

      {loading && <p role="status" className="py-10 text-center text-sm text-[#B5A98A]">Loading practices…</p>}
      {!loading && error && (
        <section role="alert" className="rounded-2xl p-5" style={{ background: '#19140e', border: '1px solid #6d4921' }}>
          <p className="text-sm text-[#F3D992]">{error}</p>
          <button onClick={() => setRetryNumber(value => value + 1)}
            className="mt-4 rounded-full px-4 py-2 text-sm" style={{ background: '#D4AF37', color: '#100e08' }}>
            Retry
          </button>
        </section>
      )}
      {signedIn === false && !dashboardIntro && <p role="status">Please sign in to open your Sadhana practices.</p>}
      {signedIn === null && !dashboardIntro && <p role="status">Checking sign-in…</p>}
      {signedIn && !loading && !error && practices.length === 0 && !dashboardIntro && (
        <p className="py-10 text-center text-sm text-[#B5A98A]">No published practices are available yet.</p>
      )}
      {!loading && !error && practices.length > 0 && !dashboardIntro && (
        <div className="flex flex-col gap-5">
          {PRACTICE_CATEGORIES.map(category => {
            const categoryPractices = practicesByCategory[category];
            return (
              <section key={category} aria-labelledby={`sadhana-category-${category}`}>
                <header className="sadhana-section-title mb-3">
                  <h2 id={`sadhana-category-${category}`}>{CATEGORY_LABELS[category]}</h2>
                  <span>{categoryPractices.length}</span>
                </header>
                {categoryPractices.length > 0
                  ? <div className="flex flex-col gap-3">
                    {categoryPractices.map((practice, index) => (
                      <SadhanaPracticeCard key={practice.id} practice={practice} index={index}
                        runtime={sessionStates[practice.id]} onOpen={() => openPractice(practice.id)} />
                    ))}
                  </div>
                  : <p className="py-4 text-center text-sm text-[#8d8067]">
                    No published {CATEGORY_LABELS[category].toLowerCase()} practices yet.
                  </p>}
              </section>
            );
          })}
        </div>
      )}
      <p className="sadhana-closing">Return to yourself, one practice at a time.</p>
      </div>
    </main>
  );
};

interface PracticeSessionProps {
  mantraOptions?: SadhanaPractice[];
  onSelectMantra?: (id: string) => void;
  onOpenJournal?: () => void;
  onOpenSavedJapa?: () => void;
  onRuntimeChange?: (runtime: PracticeRuntimeState) => void;
  practice: SadhanaPractice;
  preferredLanguage: string;
  bookmarks?: string[];
  onToggleBookmark?: (id: string) => void;
  onReadingProgressChange?: (progress: ReadingProgress) => void;
  onBack: () => void;
  onTabChange: (tab: NavTab) => void;
}

const PracticeSession: React.FC<PracticeSessionProps> = ({
  mantraOptions, onSelectMantra,
  onOpenJournal, onOpenSavedJapa, onRuntimeChange,
  practice,
  preferredLanguage,
  onReadingProgressChange,
  bookmarks = [],
  onToggleBookmark,
  onBack,
  onTabChange,
}) => {
  const [runtime, setRuntime] = useState(EMPTY_RUNTIME_STATE);
  const unified = useUnifiedSadhana();
  const [completedReadingUnits, setCompletedReadingUnits] = useState<ReadingUnit[]>([]);
  const readingUnitsRef = React.useRef<ReadingUnit[]>([]);
  const recordReadingUnit = (unit: ReadingUnit) => {
    const key = JSON.stringify(unit);
    if (readingUnitsRef.current.some(item => JSON.stringify(item) === key)) return;
    readingUnitsRef.current = [...readingUnitsRef.current, unit];
    setCompletedReadingUnits(readingUnitsRef.current);
  };
  const [timerRunning, setTimerRunning] = useState(false);
  const [malaCount, setMalaCount] = useState(0);
  const [reflection, setReflection] = useState('');
  const [submittedReflections, setSubmittedReflections] = useState<string[]>([]);
  const [audioProgressSeconds, setAudioProgressSeconds] = useState(0);
  const [practiceSession, setPracticeSession] = useState<CustomerPracticeSession | null>(null);
  const [sessionHistory, setSessionHistory] = useState<CustomerPracticeSession[]>([]);
  const [historyPage, setHistoryPage] = useState(0);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sessionStatus, setSessionStatus] = useState<'in_progress' | 'completed' | 'abandoned'>('in_progress');
  const [progressReady, setProgressReady] = useState(false);
  const [progressError, setProgressError] = useState('');
  const [savingProgress, setSavingProgress] = useState(false);
  const [retrySave, setRetrySave] = useState(0);
  const [retryLoad, setRetryLoad] = useState(0);
  const [readingProgress, setReadingProgress] = useState<ReadingProgress | null>(null);
  const saveQueue = React.useRef(Promise.resolve());
  const skipInitialSave = React.useRef(false);
  const [reading, setReading] = useState<PracticeReading | null>(null);
  const [readingError, setReadingError] = useState('');
  const [readingLoading, setReadingLoading] = useState(false);
  const [readingAttempt, setReadingAttempt] = useState(0);
  const [readerOpen, setReaderOpen] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [japaStarted, setJapaStarted] = useState(false);
  const target = getPracticeTarget(practice);
  const completionRule = practice.completion_rule ?? 'manual';
  const repetitionTarget = getRepetitionTarget(practice);
  const presentation = getPracticePresentation(practice, preferredLanguage);
  const mantraText = presentation.mantraText;
  const localizedInstructions = presentation.instructions;
  const localizedMeaning = presentation.meaning;
  const media = presentation.media;
  const coverImage = getPracticeCoverImage(practice);
  const config = practice.category_config;
  const canCountRepetitions = isCounterEnabled(practice) ||
    (practice.category === 'mantra' && practice.practice_mode === 'repetition' && practice.target_type === 'repetitions');
  const canWriteReflection = practice.category_config.allow_personal_reflection !== false;
  const completed = sessionStatus === 'completed' || isPracticeComplete(practice, runtime);
  const sessionClosed = sessionStatus !== 'in_progress';
  // Keep a visual summary for this visit, without claiming it is a persisted session.
  const runtimeListener = React.useRef(onRuntimeChange);
  runtimeListener.current = onRuntimeChange;
  useEffect(() => { runtimeListener.current?.(runtime); }, [runtime]);

  useEffect(() => {
    let active = true;
    setProgressReady(false);
    setProgressError('');
    setPracticeSession(null);
    setSessionStatus('in_progress');
    setRuntime(EMPTY_RUNTIME_STATE);
    setMalaCount(0);
    setSubmittedReflections([]);
    setAudioProgressSeconds(0);
    setReadingProgress(null);
    practiceSessionStore.loadOrStart(practice)
      .then(async saved => {
        const history = await practiceSessionStore.loadHistory(practice);
        if (!active) return;
        const progress = restorePracticeProgress(saved);
        skipInitialSave.current = true;
        setPracticeSession(saved);
        setSessionHistory(history.sessions);
        setHistoryPage(0);
        setHasMoreHistory(history.hasMore);
        setSessionStatus(saved.status);
        setRuntime({
          elapsedSeconds: progress.elapsedSeconds,
          repetitions: progress.repetitions,
          submittedEntries: progress.submittedEntries,
          audioCompleted: progress.audioCompleted,
          manuallyCompleted: progress.manuallyCompleted,
        });
        setMalaCount(progress.malaCount);
        setSubmittedReflections(progress.reflectionEntries);
        setAudioProgressSeconds(progress.audioProgressSeconds);
        setReadingProgress(progress.readingProgress);
        setProgressReady(true);
      })
      .catch(cause => {
        if (active) {
          console.error('[Sadhana session load]', cause);
          setProgressError('Progress details are temporarily unavailable.');
          setProgressReady(true);
        }
      });
    return () => { active = false; };
  }, [practice.id, practice.category, retryLoad]);

  useEffect(() => {
    if (!progressReady || !practiceSession) return;
    if (skipInitialSave.current) {
      skipInitialSave.current = false;
      return;
    }
    const snapshot: PracticeSessionProgress = {
      elapsedSeconds: runtime.elapsedSeconds,
      repetitions: runtime.repetitions,
      malaCount,
      submittedEntries: runtime.submittedEntries,
      reflectionEntries: submittedReflections,
      audioProgressSeconds,
      audioCompleted: runtime.audioCompleted,
      manuallyCompleted: runtime.manuallyCompleted,
      readingProgress,
    };
    const status = completed ? 'completed' : 'in_progress';
    const timeout = window.setTimeout(() => {
      setSavingProgress(true);
      setProgressError('');
      saveQueue.current = saveQueue.current.catch(() => undefined).then(async () => {
        const saved = await practiceSessionStore.save(practice, practiceSession, snapshot, status);
        setSessionStatus(status);
        if (status === 'completed') {
          void unified.client.complete({ kind: 'sadhana_session', id: saved.id, category: practice.category, readingUnits: readingUnitsRef.current }, saved.firebase_uid);
          // XP for japa/mantra/gratitude is pending server-side verification.
          // confirmCustomerXp only supports 'meditation' and 'japa' via the
          // authoritative path; mantra and gratitude have no deployed verifier.
          // No client-side XP balance writes are performed here.
          setSessionHistory(current => [
            saved,
            ...current.filter(item => item.id !== saved.id),
          ]);
        }
      }).catch(cause => {
        console.error('[Sadhana session save]', cause);
        setProgressError('Your practice could not be saved. Please try again.');
      }).finally(() => setSavingProgress(false));
    }, 1200);
    return () => window.clearTimeout(timeout);
  }, [
    audioProgressSeconds, completed, malaCount, practice, practiceSession, progressReady, readingProgress,
    retrySave, runtime, submittedReflections,
  ]);

  const startNewPracticeSession = async () => {
    setProgressError('');
    setProgressReady(false);
    try {
      const session = await practiceSessionStore.startNew(practice);
      readingUnitsRef.current = [];
      setCompletedReadingUnits([]);
      skipInitialSave.current = true;
      setPracticeSession(session);
      setSessionStatus('in_progress');
      setRuntime(EMPTY_RUNTIME_STATE);
      setMalaCount(0);
      setSubmittedReflections([]);
      setAudioProgressSeconds(0);
      setReadingProgress(null);
    } catch (cause) {
      setProgressError(cause instanceof Error ? cause.message : 'A new Sadhana session could not be started.');
    } finally {
      setProgressReady(true);
    }
  };

  const handleReadingProgressChange = (progress: ReadingProgress) => {
    setReadingProgress(progress);
    onReadingProgressChange?.(progress);
  };

  const loadMoreHistory = async () => {
    const nextPage = historyPage + 1;
    setLoadingHistory(true);
    setProgressError('');
    try {
      const page = await practiceSessionStore.loadHistory(practice, nextPage);
      setSessionHistory(current => [
        ...current,
        ...page.sessions.filter(item => !current.some(existing => existing.id === item.id)),
      ]);
      setHistoryPage(nextPage);
      setHasMoreHistory(page.hasMore);
    } catch (cause) {
      setProgressError(cause instanceof Error ? cause.message : 'Sadhana practice history could not be loaded.');
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (!timerRunning) return;
    const timerId = window.setInterval(() => {
      setRuntime(current => ({ ...current, elapsedSeconds: current.elapsedSeconds + 1 }));
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [timerRunning]);

  useEffect(() => {
    if (completed || !progressReady) setTimerRunning(false);
  }, [completed]);

  useEffect(() => {
    if (practice.category !== 'scripture_reading') return;
    let alive = true;
    setReadingLoading(true); setReadingError(''); setReading(null);
    resolvePracticeReading(practice).then(value => { if (alive) setReading(value); })
      .catch(error => { if (alive) setReadingError(error.message); })
      .finally(() => { if (alive) setReadingLoading(false); });
    return () => { alive = false; };
  }, [practice, readingAttempt]);

  const addReflection = (event: React.FormEvent) => {
    event.preventDefault();
    const value = reflection.trim();
    if (!value) return;
    setSubmittedReflections(current => [...current, value]);
    setReflection('');
    setRuntime(current => ({ ...current, submittedEntries: current.submittedEntries + 1 }));
  };

  const handleAudioProgress = (event: React.SyntheticEvent<HTMLAudioElement>) => {
    const progress = Math.floor(event.currentTarget.currentTime / 5) * 5;
    setAudioProgressSeconds(current => Math.max(current, progress));
  };

  const handleAudioEnded = (event: React.SyntheticEvent<HTMLAudioElement>) => {
    setAudioError(null);
    if (Number.isFinite(event.currentTarget.duration)) {
      setAudioProgressSeconds(current => Math.max(current, Math.floor(event.currentTarget.duration)));
    }
    setRuntime(current => ({ ...current, audioCompleted: true }));
  };

  const audioElements = media.map(item => (
    <div key={item.url} className="rounded-xl p-3" style={{ background: 'rgba(212,175,55,0.06)', border: '1px solid rgba(212,175,55,0.16)' }}>
      <p className="text-xs mb-2 text-[#EAB351]">{item.label}</p>
      <audio controls={!sessionClosed} preload="none" className="w-full"
        onTimeUpdate={item.label === 'Ambient audio' ? undefined : handleAudioProgress}
        onEnded={item.label === 'Ambient audio' ? undefined : handleAudioEnded}
        onError={() => setAudioError('This audio could not be played. Please try again later.')}>
        <source src={item.url} />
        Your browser does not support audio playback.
      </audio>
    </div>
  ));

  if (!progressReady || !practiceSession) {
    return (
      <main className="sadhana-page sadhana-inner-page sadhana-session mx-auto min-h-screen max-w-md px-5 pt-14 text-[#e5e2e1]">
        <button onClick={onBack} className="mb-5 text-[#D4AF37]">‹ Back to practices</button>
        {progressError
          ? <section role="alert" className="rounded-2xl border border-[#6d4921] bg-[#19140e] p-5">
            <p className="text-sm text-[#F3D992]">{progressError}</p>
            <button onClick={() => setRetryLoad(value => value + 1)} className="mt-4 rounded-full bg-[#D4AF37] px-4 py-2 text-sm text-[#100e08]">Retry</button>
          </section>
          : <p role="status" className="py-10 text-center text-sm text-[#B5A98A]">Loading your saved practice progress…</p>}
      </main>
    );
  }

  if (readerOpen && reading) return <>
    <button onClick={() => setReaderOpen(false)} className="p-4 text-[#D4AF37]">Back to practice</button>
    <ScriptureReader initialSelection={reading} bookmarks={bookmarks} onToggleBookmark={onToggleBookmark}
      onUnitComplete={sessionClosed ? undefined : recordReadingUnit} completedUnits={completedReadingUnits}
      onTabChange={onTabChange} preferredReadingLanguage={preferredLanguage}
      onReadingProgressChange={handleReadingProgressChange} />
  </>;

  return (
    <main className="sadhana-page sadhana-inner-page sadhana-session min-h-screen max-w-md mx-auto px-5 pt-14 pb-32 text-[#e5e2e1]"
      style={{ background: 'linear-gradient(180deg, #0d0b08 0%, #131008 50%, #0a0a0a 100%)' }}>
      <header className="flex items-center gap-3 mb-6">
        <button onClick={onBack} aria-label="Back to practices"
          className="w-9 h-9 rounded-full flex items-center justify-center"
          style={{ background: 'rgba(212,175,55,0.1)', border: '1px solid rgba(212,175,55,0.2)' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#D4AF37" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <div>
          <p className="text-[10px] uppercase tracking-widest text-[#A18A67]">{CATEGORY_LABELS[practice.category]}</p>
          <h1 className="font-cinzel text-lg font-bold text-[#D4AF37]">{practice.name}</h1>
        </div>
      </header>

      {(practice.category === 'japa' || practice.category === 'mantra') && !!mantraOptions?.length && <label className="sadhana-mantra-select">Selected mantra<select value={practice.id} onChange={event => onSelectMantra?.(event.target.value)}>{mantraOptions.map(item => <option key={item.id} value={item.id}>{getPracticePresentation(item, preferredLanguage).mantraName || item.name}</option>)}</select></label>}

      {coverImage && (
        <img src={coverImage} alt="" className="w-full max-h-56 rounded-2xl object-cover mb-5"
          onError={event => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = practiceImages[practice.category];
          }} />
      )}
      {practice.subtitle && <p className="text-base text-[#F3D992] mb-2">{practice.subtitle}</p>}
      {practice.description && <p className="text-sm leading-relaxed text-[#B5A98A] mb-4">{practice.description}</p>}
      <div className="flex flex-wrap gap-2 mb-4 text-[11px] text-[#A18A67]">
        {practice.difficulty && <span className="rounded-full px-3 py-1 border border-[#514124]">{practice.difficulty}</span>}
        {practice.practice_mode && <span className="rounded-full px-3 py-1 border border-[#514124]">{practice.practice_mode.replace(/_/g, ' ')}</span>}
        {practice.time_of_day && <span className="rounded-full px-3 py-1 border border-[#514124]">{practice.time_of_day.replace(/_/g, ' ')}</span>}
      </div>
      {localizedInstructions && (
        <section className="rounded-2xl p-4 mb-4" style={{ background: '#17130c', border: '1px solid rgba(212,175,55,0.16)' }}>
          <h2 className="font-cinzel text-sm text-[#EAB351] mb-2">Instructions</h2>
          <p className="text-sm leading-relaxed whitespace-pre-wrap text-[#D3B98A]">{localizedInstructions}</p>
        </section>
      )}
      {practice.benefits.length > 0 && (
        <section className="mb-4">
          <h2 className="font-cinzel text-sm text-[#EAB351] mb-2">Benefits</h2>
          <ul className="list-disc pl-5 text-sm text-[#B5A98A] space-y-1">
            {practice.benefits.map((benefit, index) => <li key={`${index}-${benefit}`}>{benefit}</li>)}
          </ul>
        </section>
      )}
      {practice.tags.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-4">
          {practice.tags.map((tag, index) => (
            <span key={`${index}-${tag}`} className="rounded-full px-3 py-1 text-[11px] text-[#D3B98A]"
              style={{ border: '1px solid rgba(212,175,55,0.2)' }}>{tag}</span>
          ))}
        </div>
      )}

      {(practice.category === 'japa' || practice.category === 'mantra') && (
        <section className="rounded-2xl p-4 mb-4" style={{ background: '#17130c', border: '1px solid rgba(212,175,55,0.16)' }}>
          {presentation.mantraName && <h2 className="font-cinzel text-sm text-[#EAB351] mb-2">{presentation.mantraName}</h2>}
          {mantraText && <p className="text-xl leading-loose whitespace-pre-wrap text-[#F3D992]">{mantraText}</p>}
          {presentation.transliteration && (
            <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap italic text-[#D3B98A]">{presentation.transliteration}</p>
          )}
          {localizedMeaning && <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-[#B5A98A]">{localizedMeaning}</p>}
        </section>
      )}

      {practice.category === 'meditation' && typeof config.breathing_guidance === 'string' && (
        <section className="rounded-2xl p-4 mb-4" style={{ background: '#17130c', border: '1px solid rgba(212,175,55,0.16)' }}>
          <h2 className="font-cinzel text-sm text-[#EAB351] mb-2">Breathing guidance</h2>
          <p className="text-sm leading-relaxed whitespace-pre-wrap text-[#D3B98A]">{config.breathing_guidance}</p>
        </section>
      )}
      {practice.category === 'meditation' && typeof config.begin_instructions === 'string' && (
        <p className="mb-3 text-sm leading-relaxed whitespace-pre-wrap text-[#D3B98A]">{config.begin_instructions}</p>
      )}
      {practice.category === 'meditation' && typeof config.end_instructions === 'string' && (
        <p className="mb-4 text-sm leading-relaxed whitespace-pre-wrap text-[#D3B98A]">{config.end_instructions}</p>
      )}

      {practice.category === 'gratitude' && presentation.prompts.length > 0 && (
        <section className="rounded-2xl p-4 mb-4" style={{ background: '#17130c', border: '1px solid rgba(212,175,55,0.16)' }}>
          <h2 className="font-cinzel text-sm text-[#EAB351] mb-2">Reflection prompts</h2>
          <ul className="list-disc pl-5 text-sm text-[#D3B98A] space-y-1">
            {presentation.prompts.map((prompt, index) => <li key={`${index}-${prompt}`}>{prompt}</li>)}
          </ul>
        </section>
      )}

      {practice.category === 'scripture_reading' && (
        <section className="rounded-2xl p-4 mb-4" style={{ background: '#17130c', border: '1px solid rgba(212,175,55,0.16)' }}>
          <h2 className="font-cinzel text-sm text-[#EAB351] mb-2">Scripture selection</h2>
          <p className="text-sm text-[#D3B98A]">
            {[presentation.scriptureName, presentation.scriptureChapter ? `Chapter ${presentation.scriptureChapter}` : null,
              scriptureVerseRange(presentation.startVerse, presentation.endVerse)]
              .filter((item): item is string => typeof item === 'string')
              .join(' · ') || 'Continue in the scripture library'}
          </p>
          {readingLoading && <ContentSkeleton />}
          {readingError && <p role="alert">{readingError} <button onClick={() => setReadingAttempt(value => value + 1)}>Retry</button></p>}
          <button disabled={!reading || readingLoading || sessionClosed} onClick={() => setReaderOpen(true)} className="mt-3 rounded-full px-4 py-2 text-sm disabled:opacity-50"
            style={{ background: '#D4AF37', color: '#100e08' }}>Read configured verses</button>
        </section>
      )}

      {target && <p className="mb-4 text-sm text-[#EAB351]">Configured target: {target.value} {target.unit}</p>}

      {canCountRepetitions && (
        <section className="rounded-2xl p-4 mb-4 text-center" style={{ background: '#17130c', border: '1px solid rgba(212,175,55,0.16)' }}>
          <JapaMalaVisualization count={runtime.repetitions} target={repetitionTarget ?? 108} active={japaStarted && !completed}/>
          {!japaStarted && <button className="sadhana-primary" disabled={sessionClosed} onClick={() => setJapaStarted(true)}>{runtime.repetitions ? 'Continue Japa' : 'Start Japa'}</button>}
          <p className="text-xs uppercase tracking-widest text-[#A18A67]">Completed repetitions</p>
          <p className="font-garamond text-4xl font-bold text-[#F3D992] my-2">{runtime.repetitions}</p>
          {repetitionTarget && <p className="mb-3 text-xs text-[#B5A98A]">Repetition target: {repetitionTarget}</p>}
          <button onClick={() => setRuntime(current => ({ ...current, repetitions: current.repetitions + 1 }))}
            disabled={completed || sessionClosed || !japaStarted} className="rounded-full px-5 py-2 text-sm disabled:opacity-50"
            style={{ background: '#D4AF37', color: '#100e08' }}>Count one complete recitation</button>
          {isMalaCounterEnabled(practice) && (
            <div className="mt-3">
              <p className="text-xs text-[#B5A98A]">Completed malas: {malaCount}</p>
              <button onClick={() => setMalaCount(value => value + 1)} disabled={completed || sessionClosed}
                className="mt-2 rounded-full px-4 py-2 text-xs disabled:opacity-50"
                style={{ border: '1px solid rgba(212,175,55,0.35)', color: '#F3D992' }}>Mark one mala complete</button>
            </div>
          )}
          {typeof config.counter_instructions === 'string' && (
            <p className="mt-3 text-xs leading-relaxed text-[#A18A67]">{config.counter_instructions}</p>
          )}
        </section>
      )}

      {(practice.practice_mode === 'timer' || completionRule === 'timer_elapsed') && (
        <section className="rounded-2xl p-4 mb-4 text-center" style={{ background: '#17130c', border: '1px solid rgba(212,175,55,0.16)' }}>
          <p className="text-xs uppercase tracking-widest text-[#A18A67]">Session timer</p>
          <p className="font-garamond text-4xl font-bold text-[#F3D992] my-2">
            {Math.floor(runtime.elapsedSeconds / 60).toString().padStart(2, '0')}:{(runtime.elapsedSeconds % 60).toString().padStart(2, '0')}
          </p>
          <button onClick={() => setTimerRunning(value => !value)} disabled={completed || sessionClosed}
            className="rounded-full px-5 py-2 text-sm disabled:opacity-50"
            style={{ background: '#D4AF37', color: '#100e08' }}>{timerRunning ? 'Pause timer' : 'Start timer'}</button>
        </section>
      )}

      {practice.category === 'gratitude' && canWriteReflection && (
        <>
        {onOpenJournal && <section className="sadhana-parchment"><h2>Today I am grateful for…</h2><p>A small blessing. A quiet moment. A reason to give thanks.</p><button className="sadhana-primary" onClick={onOpenJournal}>Open my gratitude journal</button></section>}
        <section className="rounded-2xl p-4 mb-4" style={{ background: '#17130c', border: '1px solid rgba(212,175,55,0.16)' }}>
          <h2 className="font-cinzel text-sm text-[#EAB351] mb-2">Your reflection</h2>
          <form onSubmit={addReflection}>
            <textarea value={reflection} onChange={event => setReflection(event.target.value)}
              rows={3} disabled={sessionClosed} className="w-full rounded-xl p-3 text-sm text-[#F3D992] bg-[#0d0b08] border border-[#514124]"
              placeholder="Write a private reflection for this practice." />
            <button type="submit" disabled={!reflection.trim() || completed || sessionClosed}
              className="mt-2 rounded-full px-4 py-2 text-sm disabled:opacity-50"
              style={{ background: '#D4AF37', color: '#100e08' }}>Submit entry</button>
          </form>
          {submittedReflections.length > 0 && (
            <ul className="mt-3 space-y-2 text-sm text-[#D3B98A]">
              {submittedReflections.map((entry, index) => <li key={`${index}-${entry}`} className="rounded-lg bg-[#0d0b08] p-3">{entry}</li>)}
            </ul>
          )}
        </section>
        </>
      )}

      {media.length > 0 && (
        <section className="flex flex-col gap-3 mb-4">
          <h2 className="font-cinzel text-sm text-[#EAB351]">Practice audio</h2>
          {practice.category === 'mantra' && <p className="text-xs text-[#A18A67]">Listening progress saved: {audioProgressSeconds} seconds{runtime.audioCompleted ? ' · complete' : ''}</p>}
          {audioElements}
          {audioError && <p role="alert" className="text-xs text-red-300">{audioError}</p>}
        </section>
      )}

      {(completionRule === 'manual' || completionRule === 'audio_completed') && (
        <button onClick={() => setRuntime(current => ({ ...current, manuallyCompleted: true }))}
          disabled={completed || sessionClosed || (completionRule === 'audio_completed' && !runtime.audioCompleted)} className="w-full rounded-full px-5 py-3 text-sm font-semibold disabled:opacity-60"
          style={{ background: completed ? '#4d432c' : '#D4AF37', color: '#100e08' }}>
          {completed ? 'Practice completed' : 'Mark practice complete'}
        </button>
      )}
      {completed && <p role="status" className="mt-3 text-center text-sm text-[#EAB351]">
        {sessionStatus === 'completed' ? 'Practice complete and saved to your account.' : 'Practice complete. Saving your progress…'}
      </p>}
      {sessionStatus === 'completed' && <CompletionFeedback source={{ kind: 'sadhana_session', id: practiceSession.id, category: practice.category, readingUnits: completedReadingUnits }} ownerUid={practiceSession.firebase_uid}/>}
      {sessionClosed && <button onClick={() => void startNewPracticeSession()} className="mt-3 w-full rounded-full border border-[#D4AF37]/40 px-5 py-3 text-sm text-[#F3D992]">Start a new session</button>}
      <p role={progressError ? 'alert' : 'status'} className="mt-5 text-center text-xs leading-relaxed text-[#8d8067]">
        {progressError || (savingProgress ? 'Saving your private practice progress…' : 'Progress syncs automatically and is scoped to this practice.')}
      </p>
      {progressError && <button onClick={() => setRetrySave(value => value + 1)} className="mt-2 w-full text-center text-xs text-[#F3D992]">Retry save</button>}
      {sessionHistory.some(item => item.id !== practiceSession.id) && (
        <details className="mt-5 rounded-2xl border border-[#514124] bg-[#17130c] p-4">
          <summary className="cursor-pointer text-sm text-[#EAB351]">Saved practice history</summary>
          <div className="mt-3 space-y-3">
            {sessionHistory.filter(item => item.id !== practiceSession.id).map(item => (
              <article key={item.id} className="rounded-xl bg-[#0d0b08] p-3">
                <time className="text-xs text-[#A18A67]">{new Date(item.started_at).toLocaleString()}</time>
                <p className="mt-1 text-xs text-[#D3B98A]">
                  {item.status === 'completed' ? 'Completed' : 'In progress'}
                  {practice.category === 'japa' ? ` · ${item.repetition_count} repetitions · ${item.mala_count} malas` : ''}
                  {practice.category === 'mantra' ? ` · ${item.audio_progress_seconds}s listened${item.audio_completed ? ' · complete' : ''}` : ''}
                  {practice.category === 'gratitude' ? ` · ${item.submitted_entries} entr${item.submitted_entries === 1 ? 'y' : 'ies'}` : ''}
                  {practice.category === 'scripture_reading' && item.reading_progress ? ` · verse ${item.reading_progress.verse_number}` : ''}
                </p>
                {practice.category === 'gratitude' && item.reflection_entries.map((entry, index) => (
                  <p key={`${item.id}-${index}`} className="mt-2 whitespace-pre-wrap text-sm text-[#F3D992]">{entry}</p>
                ))}
              </article>
            ))}
            {hasMoreHistory && <button disabled={loadingHistory} onClick={() => void loadMoreHistory()} className="w-full py-2 text-xs text-[#F3D992] disabled:opacity-50">{loadingHistory ? 'Loading…' : 'Load older sessions'}</button>}
          </div>
        </details>
      )}
      {practice.category === 'japa' && onOpenSavedJapa && <button className="sadhana-secondary" onClick={onOpenSavedJapa}>Open Japa library & saved sessions</button>}
    </main>
  );
};
