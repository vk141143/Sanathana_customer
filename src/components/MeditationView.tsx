import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Flower2,
  Heart,
  Info,
  ListMusic,
  MoreHorizontal,
  Pause,
  Play,
  Repeat2,
  SkipBack,
  SkipForward,
  Sparkles,
  Timer,
  Volume2,
  X,
} from 'lucide-react';
import { getMeditationConfig } from '../services/sadhana/meditationConfig';
import {
  fetchActiveMeditationCategories,
  fetchActiveMeditationPractices,
  getPracticeCoverImage,
  isPracticeComplete,
  type MeditationCategory,
  type SadhanaPractice,
} from '../services/sadhana/practiceCatalog';
import type { NavTab } from '../types';
import { useAndroidBackHandler } from '../lib/androidBack';
import {
  getMeditationScriptSteps,
  matchesMeditationFilter,
  MEDITATION_FILTERS,
  type MeditationFilter,
} from './meditation/meditationExperience';
import { MeditationAlbumLibrary } from './meditation/MeditationAlbumLibrary';
import {
  fetchMeditationBellSounds,
  fetchMeditationAlbums,
  formatTrackDuration,
  type MeditationBellSound,
  type MeditationAlbum,
  type MeditationTrack,
} from '../lib/meditationLibrary';
import { MeditationArtwork } from './meditation/MeditationArtwork';
import './meditation/meditation.css';

type MeditationScreen = 'home' | 'practices' | 'albums' | 'player' | 'script';
type MeditationOverlay = 'timer' | 'chapters' | 'more' | null;

interface MeditationViewProps {
  onBack?: () => void;
  onTabChange?: (tab: NavTab) => void;
  onCompleteSession?: (minutes: number) => void;
  initialPractice?: SadhanaPractice;
  availablePractices?: SadhanaPractice[];
  preferredLanguage?: string;
}

const isMeditationScreen = (value: unknown): value is MeditationScreen =>
  value === 'home' || value === 'practices' || value === 'albums' || value === 'player' || value === 'script';

const isMeditationOverlay = (value: unknown): value is Exclude<MeditationOverlay, null> =>
  value === 'timer' || value === 'chapters' || value === 'more';

function readScreenStack(initialPractice?: SadhanaPractice): MeditationScreen[] {
  if (initialPractice) return ['player'];
  const savedStack = window.history.state?.meditationStack;
  const saved = Array.isArray(savedStack) ? savedStack.map(item => item === 'library' ? 'albums' : item) : null;
  if (Array.isArray(saved) && saved.length && saved.every(isMeditationScreen)) return saved;
  const screen = window.history.state?.meditationScreen === 'library' ? 'albums' : window.history.state?.meditationScreen;
  return [isMeditationScreen(screen) ? screen : 'home'];
}

function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

export const MeditationView: React.FC<MeditationViewProps> = ({
  onBack,
  onTabChange,
  onCompleteSession,
  initialPractice,
  availablePractices,
  preferredLanguage = 'en',
}) => {
  const embedded = Boolean(onBack);
  const initialStack = useRef(readScreenStack(initialPractice));
  const [screenStack, setScreenStack] = useState<MeditationScreen[]>(initialStack.current);
  const screenStackRef = useRef(screenStack);
  const screen = screenStack[screenStack.length - 1] ?? 'home';
  const [heroIntroDone, setHeroIntroDone] = useState(Boolean(initialPractice));
  const heroIntroPlayed = useRef(Boolean(initialPractice));
  const [overlay, setOverlay] = useState<MeditationOverlay>(() => {
    const saved = window.history.state?.meditationOverlay;
    return isMeditationOverlay(saved) ? saved : null;
  });
  const overlayRef = useRef(overlay);
  const [practices, setPractices] = useState<SadhanaPractice[]>(
    availablePractices?.filter(item => item.category === 'meditation') ??
      (initialPractice ? [initialPractice] : []),
  );
  const [categories, setCategories] = useState<MeditationCategory[]>([]);
  const [categoryLoading, setCategoryLoading] = useState(true);
  const [categoryError, setCategoryError] = useState('');
  const [loading, setLoading] = useState(!availablePractices);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<SadhanaPractice | null>(initialPractice ?? null);
  const [selectedTrack, setSelectedTrack] = useState<MeditationTrack | null>(null);
  const [trackQueue, setTrackQueue] = useState<MeditationTrack[]>([]);
  const [repeatTrack, setRepeatTrack] = useState(false);
  const [selectedTrackAlbum, setSelectedTrackAlbum] = useState<MeditationAlbum | null>(null);
  const [meditationAlbums, setMeditationAlbums] = useState<MeditationAlbum[]>([]);
  const [meditationAlbumsLoading, setMeditationAlbumsLoading] = useState(true);
  const [meditationAlbumsError, setMeditationAlbumsError] = useState('');
  const [meditationAlbumsRevision, setMeditationAlbumsRevision] = useState(0);
  const [filter, setFilter] = useState<MeditationFilter>('all');
  const [categoryFocus, setCategoryFocus] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(
    initialPractice ? getMeditationConfig(initialPractice, preferredLanguage).defaultDuration : null,
  );
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [finished, setFinished] = useState(false);
  const [practiceCompleted, setPracticeCompleted] = useState(false);
  const [audioCompleted, setAudioCompleted] = useState(false);
  const [ambientEnabled, setAmbientEnabled] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [audioError, setAudioError] = useState('');
  const [audioPosition, setAudioPosition] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [favorite, setFavorite] = useState(false);
  const [scriptIndex, setScriptIndex] = useState(0);
  const [scriptFontSize, setScriptFontSize] = useState(18);
  const startedAt = useRef(0);
  const elapsedBase = useRef(0);
  const reportedCompletion = useRef(false);
  const initialPracticeId = useRef(initialPractice?.id);
  const guidedAudioRef = useRef<HTMLAudioElement>(null);
  const ambientAudioRef = useRef<HTMLAudioElement>(null);

  // Bell sounds from meditation_bell_sounds table
  const [bellSounds, setBellSounds] = useState<MeditationBellSound[]>([]);
  const [bellError, setBellError] = useState('');
  const [bellRevision, setBellRevision] = useState(0);
  const [selectedBellId, setSelectedBellId] = useState<string | null>(null);
  const selectedBell = bellSounds.find(b => b.id === selectedBellId)
    ?? bellSounds.find(b => b.is_default)
    ?? bellSounds[0]
    ?? null;

  useEffect(() => {
    let active = true;
    setBellError('');
    fetchMeditationBellSounds()
      .then(rows => {
        if (active) {
          setBellSounds(rows);
          setBellError('');
        }
      })
      .catch(cause => {
        if (active) {
          setBellSounds([]);
          setBellError(cause instanceof Error ? cause.message : 'Bell sounds could not be loaded.');
        }
      });
    return () => { active = false; };
  }, [bellRevision]);

  useEffect(() => {
    let active = true;
    setMeditationAlbumsLoading(true);
    setMeditationAlbumsError('');
    fetchMeditationAlbums()
      .then(rows => {
        if (active) setMeditationAlbums(rows);
      })
      .catch(cause => {
        if (active) setMeditationAlbumsError(cause instanceof Error ? cause.message : 'Meditation library could not be loaded.');
      })
      .finally(() => {
        if (active) setMeditationAlbumsLoading(false);
      });
    return () => { active = false; };
  }, [meditationAlbumsRevision]);

  const playBell = () => {
    if (!selectedBell) return;
    try {
      const audio = new Audio(selectedBell.audio_url);
      audio.volume = 0.7;
      void audio.play().catch(() => {});
    } catch {}
  };
  const content = selected ? getMeditationConfig(selected, preferredLanguage) : null;
  const scriptSteps = useMemo(
    () => selected ? getMeditationScriptSteps(selected, preferredLanguage) : [],
    [selected, preferredLanguage],
  );
  const filteredPractices = useMemo(
    () => practices.filter(practice =>
      matchesMeditationFilter(practice, filter) &&
      (!categoryFocus || practice.meditation_category_id === categoryFocus)),
    [categoryFocus, filter, practices],
  );

  const updateScreenStack = (next: MeditationScreen[]) => {
    screenStackRef.current = next;
    setScreenStack(next);
  };

  const navigate = (nextScreen: MeditationScreen) => {
    const next = [...screenStackRef.current, nextScreen];
    updateScreenStack(next);
    if (!embedded) {
      window.history.pushState({
        ...(window.history.state ?? {}),
        tab: 'meditation',
        meditationScreen: nextScreen,
        meditationStack: next,
        meditationOverlay: null,
      }, '', '#meditation');
    }
  };

  const openOverlay = (nextOverlay: Exclude<MeditationOverlay, null>) => {
    setOverlay(nextOverlay);
    overlayRef.current = nextOverlay;
    if (!embedded) {
      window.history.pushState({
        ...(window.history.state ?? {}),
        tab: 'meditation',
        meditationScreen: screen,
        meditationStack: screenStackRef.current,
        meditationOverlay: nextOverlay,
      }, '', '#meditation');
    }
  };

  const closeOverlay = () => {
    if (!overlayRef.current) return;
    if (!embedded) {
      window.history.back();
      return;
    }
    overlayRef.current = null;
    setOverlay(null);
  };

  const dismissOverlayForNavigation = () => {
    overlayRef.current = null;
    setOverlay(null);
    if (!embedded) {
      window.history.replaceState({
        ...(window.history.state ?? {}),
        meditationOverlay: null,
      }, '', '#meditation');
    }
  };

  const goBack = () => {
    if (overlayRef.current) {
      closeOverlay();
      return;
    }
    if (screenStackRef.current.length > 1) {
      if (!embedded) {
        window.history.back();
      } else {
        updateScreenStack(screenStackRef.current.slice(0, -1));
      }
      return;
    }
    if (embedded) onBack?.();
    else if (screen !== 'home') onTabChange?.('home');
  };

  useAndroidBackHandler(() => {
    if (overlayRef.current || screenStackRef.current.length > 1) {
      goBack();
      return true;
    }
    if (embedded) {
      onBack?.();
      return true;
    }
    return false;
  }, true, 700);

  useEffect(() => {
    if (screen === 'home') {
      heroIntroPlayed.current = true;
    } else if (heroIntroPlayed.current && !heroIntroDone) {
      setHeroIntroDone(true);
    }
  }, [heroIntroDone, screen]);

  useEffect(() => {
    if (embedded) return;
    const syncHistory = () => {
      const state = { ...window.history.state };
      if (state.meditationScreen === 'library') state.meditationScreen = 'albums';
      if (Array.isArray(state.meditationStack)) state.meditationStack = state.meditationStack.map((item: unknown) => item === 'library' ? 'albums' : item);
      const nextStack = Array.isArray(state?.meditationStack) &&
        state.meditationStack.length > 0 &&
        state.meditationStack.every(isMeditationScreen)
        ? state.meditationStack as MeditationScreen[]
        : [isMeditationScreen(state?.meditationScreen)
          ? state.meditationScreen
          : 'home'];
      updateScreenStack(nextStack);
      const nextOverlay = isMeditationOverlay(state?.meditationOverlay)
        ? state.meditationOverlay
        : null;
      overlayRef.current = nextOverlay;
      setOverlay(nextOverlay);
    };
    window.addEventListener('popstate', syncHistory);
    return () => window.removeEventListener('popstate', syncHistory);
  }, [embedded]);

  useEffect(() => {
    if (availablePractices) {
      setPractices(availablePractices.filter(item => item.category === 'meditation'));
      setLoading(false);
      setError('');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    fetchActiveMeditationPractices()
      .then(rows => {
        if (active) setPractices(rows);
      })
      .catch(cause => {
        if (active) setError(cause instanceof Error
          ? cause.message
          : 'Meditation content could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [availablePractices, revision]);

  useEffect(() => {
    if (embedded) {
      setCategoryLoading(false);
      return;
    }
    let active = true;
    setCategoryLoading(true);
    setCategoryError('');
    fetchActiveMeditationCategories()
      .then(rows => {
        if (active) setCategories(rows);
      })
      .catch(cause => {
        if (active) setCategoryError(cause instanceof Error
          ? cause.message
          : 'Meditation categories could not be loaded.');
      })
      .finally(() => {
        if (active) setCategoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [embedded, revision]);

  useEffect(() => {
    if (!initialPractice || initialPractice.id === initialPracticeId.current) return;
    initialPracticeId.current = initialPractice.id;
    setSelected(initialPractice);
    setDuration(getMeditationConfig(initialPractice, preferredLanguage).defaultDuration);
    setElapsed(0);
    elapsedBase.current = 0;
    setFinished(false);
    setPracticeCompleted(false);
    setAudioCompleted(false);
    reportedCompletion.current = false;
    updateScreenStack(['player']);
  }, [initialPractice, preferredLanguage]);

  useEffect(() => {
    if (!running || duration === null || selectedTrack) return;
    const timer = window.setInterval(() => {
      const currentElapsed = elapsedBase.current +
        Math.floor((Date.now() - startedAt.current) / 1000);
      setElapsed(currentElapsed);
      if (currentElapsed >= duration) finishPractice(currentElapsed);
    }, 250);
    return () => window.clearInterval(timer);
  }, [duration, running, selectedTrack]);

  useEffect(() => {
    if (!running) {
      guidedAudioRef.current?.pause();
      ambientAudioRef.current?.pause();
    }
  }, [running]);

  useEffect(() => {
    if (screen !== 'player' && screen !== 'script' && running) pausePractice();
  }, [screen]);

  useEffect(() => () => {
    guidedAudioRef.current?.pause();
    ambientAudioRef.current?.pause();
  }, []);

  useEffect(() => {
    const pauseOnBackground = () => {
      if (!document.hidden || !running) return;
      pausePractice();
    };
    document.addEventListener('visibilitychange', pauseOnBackground);
    return () => document.removeEventListener('visibilitychange', pauseOnBackground);
  }, [running]);

  const finishPractice = (activeSeconds?: number) => {
    if (reportedCompletion.current || duration === null) return;
    const completedSeconds = activeSeconds ?? (running
      ? elapsedBase.current + Math.floor((Date.now() - startedAt.current) / 1000)
      : elapsed);
    const completed = selected ? isPracticeComplete(selected, {
      elapsedSeconds: completedSeconds,
      repetitions: 0,
      submittedEntries: 0,
      audioCompleted,
      manuallyCompleted: true,
    }) : false;
    reportedCompletion.current = true;
    setElapsed(Math.min(duration, completedSeconds));
    elapsedBase.current = Math.min(duration, completedSeconds);
    setRunning(false);
    setFinished(true);
    setPracticeCompleted(completed);
    playBell();
    if (completed) onCompleteSession?.(Math.ceil(completedSeconds / 60));
  };

  const pausePractice = () => {
    if (selectedTrack) {
      guidedAudioRef.current?.pause();
      setRunning(false);
      return;
    }
    const currentElapsed = running
      ? elapsedBase.current + Math.floor((Date.now() - startedAt.current) / 1000)
      : elapsed;
    elapsedBase.current = currentElapsed;
    setElapsed(currentElapsed);
    setRunning(false);
  };

  const startPractice = () => {
    if (selectedTrack) {
      if (guidedAudioRef.current) {
        void guidedAudioRef.current.play().catch(() => {
          setAudioError('Meditation audio could not be played.');
        });
      }
      setRunning(true);
      return;
    }
    if (finished || duration === null) return;
    elapsedBase.current = elapsed;
    startedAt.current = Date.now();
    setRunning(true);
    playBell();
    if (audioEnabled && content?.guidedUrl && guidedAudioRef.current &&
        !guidedAudioRef.current.ended) {
      void guidedAudioRef.current.play().catch(() => {
        setAudioError('Guided audio could not be played. You can continue with the timer silently.');
      });
    }
    if (ambientEnabled && content?.ambientUrl && ambientAudioRef.current) {
      void ambientAudioRef.current.play().catch(() => {
        setAudioError('Ambient audio could not be played on this device.');
      });
    }
  };

  const choosePractice = (practice: SadhanaPractice, requestedDuration?: number) => {
    guidedAudioRef.current?.pause();
    ambientAudioRef.current?.pause();
    setSelectedTrack(null);
    setSelectedTrackAlbum(null);
    setSelected(practice);
    setDuration(requestedDuration ?? getMeditationConfig(practice, preferredLanguage).defaultDuration);
    setElapsed(0);
    elapsedBase.current = 0;
    setRunning(false);
    setFinished(false);
    setPracticeCompleted(false);
    setAudioCompleted(false);
    reportedCompletion.current = false;
    setAudioPosition(0);
    setAudioDuration(0);
    setAudioError('');
    setAudioEnabled(true);
    setAmbientEnabled(true);
    setFavorite(false);
    setScriptIndex(0);
    navigate('player');
  };

  const chooseTrack = (track: MeditationTrack, album: MeditationAlbum, queue?: MeditationTrack[]) => {
    if (queue) setTrackQueue(queue);
    setRepeatTrack(false);
    if (guidedAudioRef.current) guidedAudioRef.current.loop = false;
    guidedAudioRef.current?.pause();
    ambientAudioRef.current?.pause();
    setSelected(null);
    setSelectedTrack(track);
    setSelectedTrackAlbum(album);
    const trackMinutes = track.timer_enabled
      ? (track.timer_options_minutes.includes(track.default_timer_minutes ?? 0)
        ? track.default_timer_minutes
        : track.timer_options_minutes[0] ?? track.suggested_duration_minutes ?? 10)
      : null;
    setDuration(track.timer_enabled && trackMinutes
      ? trackMinutes * 60
      : track.duration_seconds);
    setElapsed(0);
    elapsedBase.current = 0;
    setRunning(false);
    setFinished(false);
    setPracticeCompleted(false);
    setAudioCompleted(false);
    reportedCompletion.current = false;
    setAudioPosition(0);
    setAudioDuration(track.duration_seconds ?? 0);
    setAudioError('');
    setAudioEnabled(true);
    setFavorite(false);
    setScriptIndex(0);
    navigate('player');
  };

  const chooseAdjacentPractice = (offset: number) => {
    if (!selected || !practices.length) return;
    const currentIndex = practices.findIndex(practice => practice.id === selected.id);
    if (currentIndex < 0) {
      choosePractice(practices[0]);
      return;
    }
    const nextIndex = (currentIndex + offset + practices.length) % practices.length;
    choosePractice(practices[nextIndex]);
  };

  const featuredPractice = practices.find(practice => practice.is_featured) ?? practices[0];
  const featuredDuration = featuredPractice
    ? getMeditationConfig(featuredPractice, preferredLanguage).defaultDuration
    : null;
  const availableCategories = categories.filter(category =>
    practices.some(practice => practice.meditation_category_id === category.id));
  const quickPractices = practices.flatMap(practice => {
    const configuredDuration = getMeditationConfig(practice, preferredLanguage).defaultDuration;
    return configuredDuration === null ? [] : [{ practice, duration: configuredDuration }];
  }).slice(0, 3);
  const currentScriptStep = scriptSteps[scriptIndex];
  const remaining = duration === null ? 0 : Math.max(0, duration - elapsed);
  const hasGuidedAudio = Boolean(content?.guidedUrl);

  const renderTopBar = (title: string, right?: React.ReactNode) => (
    <header className="meditation-screen-header">
      <button type="button" className="meditation-icon-button" aria-label="Go back" onClick={goBack}>
        <ArrowLeft size={19} />
      </button>
      <h1>{title}</h1>
      {right ?? <span className="meditation-header-spacer" aria-hidden="true" />}
    </header>
  );

  return (
    <main className="meditation-view" data-screen={screen}>
      {error && screen !== 'albums' && (
        <div className="meditation-inline-error" role="alert">
          {error}
          <button type="button" className="meditation-text-link" onClick={() => setRevision(value => value + 1)}>
            Retry
          </button>
        </div>
      )}

      {selected && content && (
        <>
          <audio
            ref={guidedAudioRef}
            aria-label="Guided meditation audio"
            preload="metadata"
            src={content.guidedUrl}
            hidden
            onLoadedMetadata={event => setAudioDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
            onTimeUpdate={event => setAudioPosition(event.currentTarget.currentTime)}
            onError={() => {
              if (content.guidedUrl) setAudioError('Guided audio could not be loaded. The session timer is still available.');
            }}
            onEnded={() => {
              setAudioPosition(audioDuration);
              setAudioCompleted(true);
              setAudioEnabled(false);
              setAudioError('Guided audio has ended. You can continue your practice with the timer.');
              pausePractice();
            }}
          />
          <audio
            ref={ambientAudioRef}
            aria-label="Ambient meditation audio"
            preload="none"
            loop
            src={content.ambientUrl}
            hidden
            onError={() => {
              if (content.ambientUrl) setAudioError('Ambient audio could not be loaded.');
            }}
          />
        </>
      )}

      {selectedTrack && (
        <audio
          ref={guidedAudioRef}
          aria-label={`${selectedTrack.title} meditation audio`}
          preload="metadata"
          src={selectedTrack.audio_url}
          hidden
          onLoadedMetadata={event => setAudioDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : selectedTrack.duration_seconds ?? 0)}
          onTimeUpdate={event => setAudioPosition(event.currentTarget.currentTime)}
          onPlaying={() => setRunning(true)}
          onPause={() => setRunning(false)}
          onEnded={() => {
            setRunning(false);
            setAudioCompleted(true);
            setFinished(true);
            playBell();
          }}
          onError={() => setAudioError('Meditation audio could not be loaded.')}
        />
      )}

      {screen === 'home' && (
        <>
          <section
            className="meditation-home-hero"
            data-intro={heroIntroDone ? 'complete' : 'active'}
            aria-label="Meditation"
          >
            <div className="meditation-home-top">
              <button
                type="button"
                className="meditation-icon-button"
                aria-label="Return to Home"
                onClick={() => onTabChange?.('home')}
              >
                <ArrowLeft size={19} />
              </button>
              <button
                type="button"
                className="meditation-icon-button"
                aria-label="Meditation information"
                onClick={() => openOverlay('more')}
              >
                <Info size={19} />
              </button>
            </div>
            <div className="meditation-home-title">
              <svg
                className="meditation-home-lotus"
                viewBox="0 0 72 64"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M36 47C23 35 23 19 36 7c13 12 13 28 0 40Z" />
                <path d="M35 46C20 43 10 34 8 21c13 2 23 11 28 25Z" />
                <path d="M37 46c15-3 25-12 27-25-13 2-23 11-28 25Z" />
                <path d="M9 46c8 7 17 10 27 10s19-3 27-10" />
                <path d="M18 48c6 7 12 10 18 12 6-2 12-5 18-12" />
              </svg>
              <h1>Meditation</h1>
              <p>Inner Stillness · Clarity · Balance</p>
            </div>
          </section>

          <div className="meditation-home-sections">
            <section aria-labelledby="meditation-today-heading">

              {loading ? (
                <p className="meditation-empty-state" role="status">Finding a practice for you…</p>
              ) : featuredPractice ? (
                <article className="meditation-feature-card">
                  <span className="meditation-lotus-badge" aria-hidden="true"><Flower2 size={27} /></span>
                  <div className="meditation-feature-copy">
                    <h3 id="meditation-today-heading">Today&apos;s Practice</h3>
                    <p>{featuredPractice.name}</p>
                    {(featuredPractice.subtitle || featuredPractice.description) && (
                      <p>{featuredPractice.subtitle || featuredPractice.description}</p>
                    )}
                    {featuredDuration !== null && (
                      <div className="meditation-library-meta">
                        <Clock3 size={12} />
                        {Math.round(featuredDuration / 60)} min
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="meditation-play-button"
                    aria-label={`Open ${featuredPractice.name}`}
                    onClick={() => choosePractice(featuredPractice)}
                  >
                    <Play size={21} fill="currentColor" />
                  </button>
                </article>
              ) : !error ? (
                <p className="meditation-empty-state">No published meditation practices are available yet.</p>
              ) : null}
            </section>

            <section aria-labelledby="meditation-categories-heading">
              <div className="meditation-section-heading">
                <h2 id="meditation-categories-heading"><Flower2 size={21} aria-hidden="true" /> Meditation Library</h2>
                <button type="button" className="meditation-text-link" onClick={() => navigate('albums')}>
                  View All <ChevronRight size={15} />
                </button>
              </div>
              {meditationAlbumsLoading ? (
                <p className="meditation-empty-state" role="status">Loading meditation library…</p>
              ) : meditationAlbumsError ? (
                <p className="meditation-empty-state" role="alert">
                  {meditationAlbumsError}
                  <button type="button" className="meditation-text-link" onClick={() => setMeditationAlbumsRevision(value => value + 1)}>
                    Retry
                  </button>
                </p>
              ) : meditationAlbums.length > 0 ? (
                <div className="meditation-category-row">
                  {meditationAlbums.slice(0, 4).map(album => {
                    return (
                      <button
                        type="button"
                        className="meditation-category-card"
                        key={album.id}
                        aria-label={`Open ${album.title}`}
                        onClick={() => navigate('albums')}
                      >
                        {album.cover_image_url ? (
                          <img
                            src={album.cover_image_url}
                            alt=""
                            loading="lazy"
                            onError={event => { event.currentTarget.style.display = 'none'; }}
                          />
                        ) : <Flower2 className="meditation-category-symbol" size={27} aria-hidden="true" />}
                        <span>{album.title}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="meditation-empty-state">No published meditation albums are available yet.</p>
              )}
            </section>

            <section aria-labelledby="meditation-journey-heading">

              <div className="meditation-progress-card meditation-progress-card--unavailable" role="status">
                <span className="meditation-progress-mark" aria-hidden="true"><Sparkles size={24} /></span>
                <span className="meditation-progress-copy">
                  <strong id="meditation-journey-heading">Continue Your Journey</strong>
                  <span>Session recovery is unavailable</span>
                  <span>Saved meditation progress cannot be resumed from this screen yet.</span>
                </span>
              </div>
            </section>

            {quickPractices.length > 0 && (
              <section aria-labelledby="meditation-quick-heading">
                <div className="meditation-section-heading">
                  <h2 id="meditation-quick-heading">Quick Practices</h2>
                </div>
                <div className="meditation-quick-row">
                  {quickPractices.map(({ practice, duration: practiceDuration }) => (
                    <button
                      type="button"
                      className="meditation-quick-card"
                      key={practice.id}
                      onClick={() => choosePractice(practice, practiceDuration)}
                    >
                      <strong>{Math.round(practiceDuration / 60)} min</strong>
                      <span>{practice.name}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        </>
      )}

      {screen === 'practices' && (
        <>
          {renderTopBar('Meditation Practices')}
          <section className="meditation-library-content" aria-label="Meditation practices">
            <div className="meditation-filter-list" role="group" aria-label="Filter meditations">
              {MEDITATION_FILTERS.map(item => (
                <button
                  type="button"
                  className="meditation-filter-pill"
                  key={item.id}
                  aria-pressed={filter === item.id}
                  onClick={() => {
                    setFilter(item.id);
                    setCategoryFocus(null);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {loading ? (
              <p className="meditation-empty-state" role="status">Loading meditation practices…</p>
            ) : filteredPractices.length ? (
              <div className="meditation-library-list">
                {filteredPractices.map(practice => {
                  const image = getPracticeCoverImage(practice);
                  const practiceContent = getMeditationConfig(practice, preferredLanguage);
                  return (
                    <button
                      type="button"
                      className="meditation-library-card w-full"
                      key={practice.id}
                      aria-label={`Open ${practice.name}`}
                      onClick={() => choosePractice(practice)}
                    >
                      <span className="meditation-library-art">
                        {image
                          ? <img src={image} alt="" loading="lazy" onError={event => {
                            event.currentTarget.style.display = 'none';
                          }} />
                          : <span className="meditation-library-art-fallback"><Flower2 size={28} /></span>}
                      </span>
                      <span className="meditation-library-info">
                        <h2>{practice.name}</h2>
                        {(practice.subtitle || practice.description) && (
                          <p>{practice.subtitle || practice.description}</p>
                        )}
                        {practiceContent.defaultDuration !== null && (
                          <span className="meditation-library-meta">
                            <Clock3 size={12} />
                            {Math.round(practiceContent.defaultDuration / 60)} min
                          </span>
                        )}
                      </span>
                      <span className="meditation-play-button" aria-hidden="true">
                        <ChevronRight size={18} />
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="meditation-empty-state">
                {error ? 'Meditations could not be loaded. Please retry.' : 'No meditations are available in this category yet.'}
              </p>
            )}
          </section>
        </>
      )}

      {screen === 'albums' && (
        <MeditationAlbumLibrary
          key={`meditation-albums-${screenStack.length}`}
          onBack={goBack}
          onHome={() => {
            updateScreenStack(['home']);
            if (!embedded) {
              window.history.replaceState({
                ...(window.history.state ?? {}),
                tab: 'meditation',
                meditationScreen: 'home',
                meditationStack: ['home'],
                meditationOverlay: null,
              }, '', '#meditation');
            }
          }}
          onTrackSelect={chooseTrack}
          bellAudioUrl={selectedBell?.audio_url ?? null}
          bells={bellSounds}
          selectedBellId={selectedBell?.id ?? null}
          onSelectBell={setSelectedBellId}
          bellError={bellError}
          onRetryBells={() => setBellRevision(value => value + 1)}
          useBrowserHistory={false}
        />
      )}

      {screen === 'player' && selectedTrack && (
        <section className="meditation-session" aria-label={`${selectedTrack.title} meditation player`}>
          <MeditationArtwork className="meditation-session-art" src={selectedTrack.thumbnail_url} fallback={selectedTrackAlbum?.cover_image_url} />
          <div className="meditation-session-top">
            <button type="button" className="meditation-icon-button" aria-label="Go back" onClick={goBack}>
              <ArrowLeft size={19} />
            </button>
            <button
              type="button"
              className="meditation-icon-button"
              aria-label={favorite ? 'Remove from favourites' : 'Add to favourites'}
              aria-pressed={favorite}
              onClick={() => setFavorite(value => !value)}
            >
              <Heart size={19} fill={favorite ? 'currentColor' : 'none'} />
            </button>
          </div>
          <div className="meditation-session-body">
            <span className="meditation-session-art-space" aria-hidden="true" />
            <h1>{selectedTrack.title}</h1>
            <p>
              {selectedTrack.track_type?.replace(/_/g, ' ') || 'Meditation'}
              {selectedTrack.duration_seconds !== null ? ` · ${Math.round(selectedTrack.duration_seconds / 60)} min` : ''}
            </p>
            {audioError && <p className="meditation-inline-error" role="alert">{audioError}</p>}
          </div>
          <div className="meditation-playback">
            <input
              className="meditation-progress-range"
              aria-label="Meditation playback progress"
              type="range"
              min="0"
              max={audioDuration || selectedTrack.duration_seconds || 1}
              value={audioPosition}
              style={{ '--meditation-progress': `${Math.min(100, audioPosition / (audioDuration || selectedTrack.duration_seconds || 1) * 100)}%` } as React.CSSProperties}
              onChange={event => {
                const nextPosition = Number(event.target.value);
                if (guidedAudioRef.current) guidedAudioRef.current.currentTime = nextPosition;
                setAudioPosition(nextPosition);
              }}
            />
            <div className="meditation-time-row">
              <span>{formatTime(audioPosition)}</span>
              <span>{formatTime(audioDuration || selectedTrack.duration_seconds || 0)}</span>
            </div>
            <div className="meditation-player-controls">
              <button type="button" aria-label="Repeat meditation" aria-pressed={repeatTrack} onClick={() => {
                const next = !repeatTrack;
                setRepeatTrack(next);
                if (guidedAudioRef.current) guidedAudioRef.current.loop = next;
              }}>
                <Repeat2 size={19} />
              </button>
              <button type="button" aria-label="Previous meditation" disabled={trackQueue.findIndex(track => track.id === selectedTrack.id) <= 0} onClick={() => {
                const index = trackQueue.findIndex(track => track.id === selectedTrack.id);
                if (index > 0 && selectedTrackAlbum) chooseTrack(trackQueue[index - 1], selectedTrackAlbum);
              }}><SkipBack size={22} fill="currentColor" /></button>
              <button
                type="button"
                className="meditation-main-play"
                aria-label={running ? 'Pause meditation' : 'Start meditation'}
                onClick={running ? pausePractice : startPractice}
              >
                {running ? <Pause size={23} fill="currentColor" /> : <Play size={24} fill="currentColor" />}
              </button>
              <button type="button" aria-label="Next meditation" disabled={trackQueue.findIndex(track => track.id === selectedTrack.id) >= trackQueue.length - 1} onClick={() => {
                const index = trackQueue.findIndex(track => track.id === selectedTrack.id);
                if (trackQueue[index + 1] && selectedTrackAlbum) chooseTrack(trackQueue[index + 1], selectedTrackAlbum);
              }}><SkipForward size={22} fill="currentColor" /></button>
              <button type="button" aria-label={favorite ? 'Unfavourite meditation' : 'Favourite meditation'} aria-pressed={favorite} onClick={() => setFavorite(value => !value)}><Heart size={21} fill={favorite ? 'currentColor' : 'none'} /></button>
            </div>
          </div>
          <nav className="meditation-session-actions" aria-label="Meditation session tools">
            <button type="button" disabled aria-label="Chapters unavailable">
              <ListMusic size={19} /><span>Chapters</span>
            </button>
            <button type="button" onClick={() => navigate('script')}>
              <BookOpen size={19} /><span>Script</span>
            </button>
            <button type="button" onClick={() => openOverlay('timer')}>
              <Timer size={19} /><span>Timer</span>
            </button>
            <button type="button" onClick={() => openOverlay('more')}>
              <MoreHorizontal size={20} /><span>More</span>
            </button>
          </nav>
        </section>
      )}

      {screen === 'player' && selected && content && (
        <section className="meditation-session" aria-label={`${selected.name} meditation player`}>
          {getPracticeCoverImage(selected) && (
            <img className="meditation-session-art" src={getPracticeCoverImage(selected)!} alt="" />
          )}
          <div className="meditation-session-top">
            <button type="button" className="meditation-icon-button" aria-label="Go back" onClick={goBack}>
              <ArrowLeft size={19} />
            </button>
            <button
              type="button"
              className="meditation-icon-button"
              aria-label={favorite ? 'Remove from favourites' : 'Add to favourites'}
              aria-pressed={favorite}
              onClick={() => setFavorite(value => !value)}
            >
              <Heart size={19} fill={favorite ? 'currentColor' : 'none'} />
            </button>
          </div>

          <div className="meditation-session-body">
            <span className="meditation-session-art-space" aria-hidden="true" />
            <h1>{selected.name}</h1>
            <p>
              {content.sessionType === 'guided' ? 'Guided Meditation' : 'Meditation'}
              {duration === null ? ' · Duration not configured' : ` · ${Math.round(duration / 60)} min`}
            </p>
            {duration === null && (
              <p className="meditation-empty-state" role="status">
                A timer cannot start until this practice has a published duration.
              </p>
            )}
            {finished && (
              <p className="meditation-session-complete" role="status">
                {practiceCompleted
                  ? 'Meditation complete. Take a moment before you return.'
                  : 'Session ended. The configured completion requirement was not met.'}
              </p>
            )}
            {audioError && <p className="meditation-inline-error" role="alert">{audioError}</p>}
          </div>

          <div className="meditation-playback">
            <input
              className="meditation-progress-range"
              aria-label="Meditation playback progress"
              type="range"
              min="0"
              max={audioDuration || duration || 1}
              value={hasGuidedAudio && audioDuration ? audioPosition : elapsed}
              disabled={!hasGuidedAudio || !audioDuration}
              onChange={event => {
                const nextPosition = Number(event.target.value);
                if (guidedAudioRef.current) guidedAudioRef.current.currentTime = nextPosition;
                setAudioPosition(nextPosition);
              }}
            />
            <div className="meditation-time-row">
              <span>{hasGuidedAudio && audioDuration ? formatTime(audioPosition) : formatTime(elapsed)}</span>
              <span>
                {hasGuidedAudio && audioDuration
                  ? formatTime(audioDuration)
                  : duration === null ? '—' : formatTime(duration)}
              </span>
            </div>
            <div className="meditation-player-controls">
              <button type="button" aria-label="Previous meditation" onClick={() => chooseAdjacentPractice(-1)}>
                <SkipBack size={21} />
              </button>
              <button
                type="button"
                className="meditation-main-play"
                aria-label={running ? 'Pause meditation'
                  : finished ? 'Practice complete'
                    : duration === null ? 'Meditation duration unavailable' : 'Start meditation'}
                onClick={running ? pausePractice : startPractice}
                disabled={finished || duration === null}
              >
                {running ? <Pause size={23} fill="currentColor" /> : <Play size={24} fill="currentColor" />}
              </button>
              <button type="button" aria-label="Next meditation" onClick={() => chooseAdjacentPractice(1)}>
                <SkipForward size={21} />
              </button>
              <span className="sr-only" role="timer">Time remaining {formatTime(remaining)}</span>
            </div>
            {!finished && duration !== null && (
              <button type="button" className="meditation-text-link mx-auto" onClick={() => finishPractice()}>
                Finish meditation
              </button>
            )}
          </div>

          <nav className="meditation-session-actions" aria-label="Meditation session tools">
            <button type="button" onClick={() => openOverlay('chapters')}>
              <ListMusic size={19} />
              <span>Guidance</span>
            </button>
            <button type="button" onClick={() => navigate('script')}>
              <BookOpen size={19} />
              <span>Script</span>
            </button>
            <button type="button" onClick={() => openOverlay('timer')}>
              <Timer size={19} />
              <span>Timer</span>
            </button>
            <button type="button" onClick={() => openOverlay('more')}>
              <MoreHorizontal size={20} />
              <span>More</span>
            </button>
          </nav>
        </section>
      )}

      {screen === 'script' && selected && (
        <section className="meditation-script-page" aria-label={`${selected.name} script`}>
          {renderTopBar('Meditation Script', (
            <button
              type="button"
              className="meditation-icon-button"
              aria-label="Increase text size"
              onClick={() => setScriptFontSize(size => Math.min(26, size + 2))}
            >
              Aa
            </button>
          ))}
          <div className="meditation-script-toolbar">
            <button
              type="button"
              className="meditation-text-link"
              aria-label="Decrease text size"
              onClick={() => setScriptFontSize(size => Math.max(15, size - 2))}
            >
              A−
            </button>
          </div>
          <article className="meditation-script-card" style={{ '--meditation-script-size': `${scriptFontSize}px` } as React.CSSProperties}>
            <Flower2 className="meditation-script-ornament" size={30} aria-hidden="true" />
            {currentScriptStep ? (
              <>
                <h1>{currentScriptStep.title}</h1>
                <div className="meditation-script-text">{currentScriptStep.text}</div>
              </>
            ) : (
              <>
                <h1>Guidance coming soon</h1>
                <div className="meditation-script-text">
                  Script guidance has not been added for this meditation yet. You can continue listening to the session.
                </div>
              </>
            )}
          </article>
          <div className="meditation-script-navigation">
            <button
              type="button"
              aria-label="Previous guidance"
              disabled={scriptIndex <= 0}
              onClick={() => setScriptIndex(index => Math.max(0, index - 1))}
            >
              <ChevronLeft size={24} />
            </button>
            <span>{scriptSteps.length ? `${scriptIndex + 1} of ${scriptSteps.length}` : 'No steps'}</span>
            <button
              type="button"
              aria-label="Next guidance"
              disabled={!scriptSteps.length || scriptIndex >= scriptSteps.length - 1}
              onClick={() => setScriptIndex(index => Math.min(scriptSteps.length - 1, index + 1))}
            >
              <ChevronRight size={24} />
            </button>
          </div>
        </section>
      )}

      {screen === 'script' && selectedTrack && (
        <section className="meditation-script-page" aria-label={`${selectedTrack.title} script`}>
          {renderTopBar('Meditation Script', (
            <button
              type="button"
              className="meditation-icon-button"
              aria-label="Increase text size"
              onClick={() => setScriptFontSize(size => Math.min(26, size + 2))}
            >
              Aa
            </button>
          ))}
          <div className="meditation-script-toolbar">
            <button
              type="button"
              className="meditation-text-link"
              aria-label="Decrease text size"
              onClick={() => setScriptFontSize(size => Math.max(15, size - 2))}
            >
              A−
            </button>
          </div>
          <article className="meditation-script-card" style={{ '--meditation-script-size': `${scriptFontSize}px` } as React.CSSProperties}>
            <Flower2 className="meditation-script-ornament" size={30} aria-hidden="true" />
            <h1>{selectedTrack.guidance_title || selectedTrack.title}</h1>
            <div className="meditation-script-text">
              {selectedTrack.guidance_script || selectedTrack.description || 'Guidance has not been added for this meditation track yet. You can continue listening to the session.'}
            </div>
          </article>
          <div className="meditation-script-navigation">
            <button type="button" aria-label="Previous guidance" disabled><ChevronLeft size={24} /></button>
            <span>{selectedTrack.description ? '1 of 1' : 'No guidance'}</span>
            <button type="button" aria-label="Next guidance" disabled><ChevronRight size={24} /></button>
          </div>
        </section>
      )}

      {!loading && !selected && !selectedTrack && screen === 'player' && (
        <>
          {renderTopBar('Meditation')}
          <p className="meditation-empty-state">Select a published meditation to begin.</p>
        </>
      )}

      {overlay && (
        <div className="meditation-overlay" role="presentation" onClick={closeOverlay}>
          <section
            className="meditation-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="meditation-sheet-title"
            onClick={event => event.stopPropagation()}
          >
            <div className="meditation-sheet-heading">
              <h2 id="meditation-sheet-title">
                {overlay === 'timer' ? 'Meditation Timer'
                  : overlay === 'chapters' ? 'Practice Guidance'
                    : selected ? 'Session Settings' : 'Meditation Information'}
              </h2>
              <button type="button" className="meditation-icon-button" aria-label="Close" onClick={closeOverlay}>
                <X size={18} />
              </button>
            </div>
            {overlay === 'timer' && (
              <>
                <p className="text-sm text-[#e9d2ac]">
                  {selectedTrack
                    ? selectedTrack.timer_enabled
                      ? 'Choose a duration for this meditation.'
                      : 'A timer is unavailable because timer settings are disabled for this track.'
                    : content?.durations.length
                    ? 'Choose a duration for this meditation.'
                    : 'A timer is unavailable because no duration is configured for this practice.'}
                </p>
                <div className="meditation-duration-options">
                  {(selectedTrack
                    ? selectedTrack.timer_options_minutes.map(minutes => minutes * 60)
                    : content?.durations ?? []).map(seconds => (
                    <button
                      type="button"
                      key={seconds}
                      aria-pressed={duration === seconds}
                      disabled={running}
                      onClick={() => {
                        setDuration(seconds);
                        setElapsed(0);
                        elapsedBase.current = 0;
                        setFinished(false);
                        reportedCompletion.current = false;
                      }}
                    >
                      {Math.round(seconds / 60)} min
                    </button>
                  ))}
                </div>
                <button type="button" className="meditation-sheet-action" onClick={closeOverlay}>
                  <span>Done</span><Check size={17} />
                </button>
              </>
            )}
            {overlay === 'chapters' && (
              <div className="grid gap-2">
                {scriptSteps.length ? scriptSteps.map((step, index) => (
                  <button
                    type="button"
                    className="meditation-sheet-action"
                    key={`${step.title}-${index}`}
                    onClick={() => {
                      setScriptIndex(index);
                      dismissOverlayForNavigation();
                      navigate('script');
                    }}
                  >
                    <span>{index + 1}. {step.title}</span><ChevronRight size={17} />
                  </button>
                )) : <p className="meditation-empty-state">No guidance chapters are available for this meditation.</p>}
              </div>
            )}
            {overlay === 'more' && (
              <div>
                {selected ? (
                  <>
                    {content?.ambientUrl ? (
                      <label className="meditation-sheet-action">
                        <span className="flex items-center gap-2"><Volume2 size={17} /> Ambient sound</span>
                        <input
                          type="checkbox"
                          checked={ambientEnabled}
                          onChange={event => {
                            const enabled = event.target.checked;
                            setAmbientEnabled(enabled);
                            if (enabled && running && content.ambientUrl && ambientAudioRef.current) {
                              void ambientAudioRef.current.play().catch(() => setAudioError('Ambient audio could not be played on this device.'));
                            } else if (!enabled) ambientAudioRef.current?.pause();
                          }}
                        />
                      </label>
                    ) : (
                      <p className="meditation-empty-state">Ambient audio is not available for this practice.</p>
                    )}
                    {bellError && <p className="meditation-empty-state" role="alert">{bellError}<button type="button" onClick={() => setBellRevision(value => value + 1)}>Retry bell sounds</button></p>}
                    {bellSounds.length > 0 && (
                      <div style={{ marginTop: 12 }}>
                        <p style={{ margin: '0 0 8px', color: '#f1d8ae', fontSize: 'var(--font-secondary)' }}>Bell sound</p>
                        <div style={{ display: 'grid', gap: 6 }}>
                          {bellSounds.map(bell => (
                            <button
                              type="button"
                              key={bell.id}
                              className="meditation-sheet-action"
                              aria-pressed={selectedBell?.id === bell.id}
                              style={selectedBell?.id === bell.id ? { background: 'linear-gradient(135deg,#ffe291,#eba930)', color: '#331a07', fontWeight: 700 } : undefined}
                              onClick={() => setSelectedBellId(bell.id)}
                            >
                              <span>{bell.name}{bell.is_default ? ' (default)' : ''}</span>
                              {selectedBell?.id === bell.id && <Check size={15} />}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      className="meditation-sheet-action"
                      onClick={() => {
                        setAudioEnabled(false);
                        guidedAudioRef.current?.pause();
                        closeOverlay();
                      }}
                    >
                      <span>Continue without guided audio</span><Check size={17} />
                    </button>
                    <p className="mt-4 text-xs leading-relaxed text-[#d9c4a4]">
                      This meditation timer is local to the current screen; it does not create a saved session record.
                    </p>
                    {(selected.description || selected.subtitle) && (
                      <p className="mt-2 text-xs leading-relaxed text-[#d9c4a4]">
                        {selected.description || selected.subtitle}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="meditation-empty-state">
                    Choose a published meditation to view its guidance, audio, and session settings.
                  </p>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
};
