import { GlobalAudioPlayer } from './components/audio/GlobalAudioPlayer';
import { festivalLocation, festivalDetailHash } from './lib/festivalNavigation';
import { useState, useEffect, useCallback, useReducer, lazy, Suspense } from 'react';
import { logout, getSessionUser } from './lib/auth';
import { NavTab, UserProfile, SadhanaTask } from './types';
import { TEMPLES_DATA, SPIRITUAL_EVENTS, EMOTION_HEALING_CATEGORIES } from './data/temples';
import { DEFAULT_SADHANA_TASKS } from './data/sadhana';

import { SplashModal } from './components/SplashModal';
import { AuthenticationJourney } from './components/journey/AuthenticationJourney';
import { clearJourney, readJourney } from './lib/authJourneyState';
import type { JourneyMode } from './lib/introSequence';
import { BottomNav } from './components/BottomNav';
import { HomeView } from './components/HomeView';
import { ContentSkeleton } from './components/ContentSkeleton';
import { PageContentBoundary } from './components/PageContentBoundary';
import { prefersReducedMotion } from './components/HomeHeroSequence';
import { homeHeroSessionReducer, INITIAL_HOME_HERO_SESSION } from './lib/homeHeroSession';
const ScriptureReader = lazy(() => import('./components/ScriptureReader').then(m => ({ default: m.ScriptureReader })));
const SadhanaTracker = lazy(() => import('./components/SadhanaTracker').then(m => ({ default: m.SadhanaTracker })));
const DevotionalAudioView = lazy(() => import('./components/audio/DevotionalAudioView').then(m => ({ default: m.DevotionalAudioView })));
const PravachanaluView = lazy(() => import('./components/PravachanaluView').then(m => ({ default: m.PravachanaluView })));
const MeditationView = lazy(() => import('./components/MeditationView').then(m => ({ default: m.MeditationView })));
const ExploreView = lazy(() => import('./components/ExploreView').then(m => ({ default: m.ExploreView })));
const TempleMapView = lazy(() => import('./components/TempleMapView').then(m => ({ default: m.TempleMapView })));
const ProfileView = lazy(() => import('./components/ProfileView').then(m => ({ default: m.ProfileView })));
const AchievementsView = lazy(() => import('./components/AchievementsView').then(m => ({ default: m.AchievementsView })));
import { AuthView } from './components/AuthView';
const NotificationsView = lazy(() => import('./components/NotificationsView').then(m => ({ default: m.NotificationsView })));
const FestivalsListView = lazy(() => import('./components/FestivalsListView').then(m => ({ default: m.FestivalsListView })));
const FestivalDetailView = lazy(() => import('./components/FestivalDetailView').then(m => ({ default: m.FestivalDetailView })));

const GratitudeModal = lazy(() => import('./components/GratitudeModal').then(m => ({ default: m.GratitudeModal })));
const JapaCounterModal = lazy(() => import('./components/JapaCounterModal').then(m => ({ default: m.JapaCounterModal })));
const AddTaskModal = lazy(() => import('./components/AddTaskModal').then(m => ({ default: m.AddTaskModal })));
const NotesModal = lazy(() => import('./components/NotesModal').then(m => ({ default: m.NotesModal })));
import { fetchActiveSadhanaPractices } from './services/sadhana/practiceCatalog';
import { practiceSessionStore, restorePracticeProgress } from './services/sadhana/practiceSessions';

import { readRegistrationDraft } from './lib/registrationDraft';

const LoadingShell = () => <div className="min-h-screen bg-[#0A0A0A]" aria-busy="true"><span className="sr-only">Restoring session</span></div>;
let restoration: ReturnType<typeof getSessionUser> | undefined;
const restoreSession = () => restoration ??= getSessionUser().finally(() => { restoration = undefined; });

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [startupError, setStartupError] = useState('');
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [showTempleJourney, setShowTempleJourney] = useState(() => !!readJourney());
  const [journeyMode, setJourneyMode] = useState<JourneyMode>(() => readJourney()?.mode ?? 'register');
  const [selectedFestivalId, setSelectedFestivalId] = useState<string | null>(() => festivalLocation(window.location.hash).festivalId);
  const [selectedOccurrenceId, setSelectedOccurrenceId] = useState<string | null>(() => festivalLocation(window.location.hash).occurrenceId);

  const [showSplash, setShowSplash] = useState<boolean>(() => {
    if (readJourney()) return false;
    try {
      const saved = localStorage.getItem('sanatana_user');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.isLoggedIn) return false;
      }
    } catch {}
    return true;
  });
  const [currentTab, setCurrentTab] = useState<NavTab>(() => {
    const tab = festivalLocation(window.location.hash).tab;
    const VALID_TABS = ['home','music','library','pravachanalu','explore','sadhana','profile','meditation','achievements','auth','notifications','festivals'];
    if (VALID_TABS.includes(tab)) return tab as NavTab;
    try {
      const saved = localStorage.getItem('sanatana_user');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.isLoggedIn) {
          const last = localStorage.getItem('harved_last_tab');
          if (last && VALID_TABS.includes(last) && last !== 'auth') return last as NavTab;
        }
      }
    } catch {}
    return 'home';
  });
  useEffect(() => {
    if (!window.history.state?.tab) window.history.replaceState({ ...window.history.state, tab: currentTab }, '');
    const back = () => {
      const location = festivalLocation(window.location.hash);
      const tab = location.tab || window.history.state?.tab;
      setSelectedFestivalId(location.festivalId);
      setSelectedOccurrenceId(location.occurrenceId);
      if (['home','music','library','pravachanalu','explore','sadhana','profile','meditation','achievements','auth','notifications','festivals'].includes(tab)) setCurrentTab(tab);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const [homeHeroSession, dispatchHomeHeroSession] = useReducer(
    homeHeroSessionReducer,
    INITIAL_HOME_HERO_SESSION,
  );
  const [showTempleMap, setShowTempleMap] = useState<boolean>(false);

  // Persistent User Profile State
  const [user, setUser] = useState<UserProfile>(() => {
    const saved = localStorage.getItem('sanatana_user');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // Only restore if explicitly logged in
        if (parsed.isLoggedIn) return parsed;
      } catch {}
    }
    return {
      name: '',
      title: 'Seeker of Truth',
      avatar: '',
      dayStreak: 0,
      booksRead: 0,
      eventsCount: 0,
      isLoggedIn: false,
      email: '',
      preferred_reading_language: 'en',
      reading_progress: null,
      bookmarks: [],
      notes: {},
      gratitudeLogs: [],
      chantCount: 108,
    };
  });

  useEffect(() => {
    let active = true;
    setStartupError('');
    void (readJourney() ? Promise.resolve(null) : restoreSession()).then(session => {
      if (!active) return;
      if (readJourney()) {
        setUser(prev => ({ ...prev, isLoggedIn: false }));
        setCurrentTab('auth'); setShowSplash(false); setShowTempleJourney(true);
      } else if (session) {
        const lastTab = (() => { try { const t = localStorage.getItem('harved_last_tab'); return (t && t !== 'auth') ? t as NavTab : 'home'; } catch { return 'home' as NavTab; } })();
        setUser(prev => ({ ...prev, id: session.id, name: session.fullName, email: session.email,
          avatar: session.avatarUrl ?? '', dayStreak: session.dayStreak, booksRead: session.booksRead,
          eventsCount: session.eventsCount, chantCount: session.chantCount, isLoggedIn: true }));
        setCurrentTab(lastTab);
        setShowSplash(false);
      } else {
        setUser(prev => ({ ...prev, isLoggedIn: false }));
        setShowSplash(true);
      }
      setAuthReady(true);
    }).catch(error => { if (active) setStartupError(error?.message || 'Could not restore your session.'); });
    return () => { active = false; };
  }, [restoreAttempt]);

  // Persistent Sadhana Tasks State
  const [sadhanaTasks, setSadhanaTasks] = useState<SadhanaTask[]>(() => {
    const saved = localStorage.getItem('sanatana_sadhana');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }
    return DEFAULT_SADHANA_TASKS;
  });

  // Modals state
  const [isGratitudeOpen, setIsGratitudeOpen] = useState(false);
  const [isChantingOpen, setIsChantingOpen] = useState(false);
  const [isAddTaskOpen, setIsAddTaskOpen] = useState(false);
  const [isNotesOpen, setIsNotesOpen] = useState(false);

  // Sync state to local storage
  useEffect(() => {
    if (authReady) localStorage.setItem('sanatana_user', JSON.stringify(user));
  }, [user, authReady]);

  useEffect(() => {
    localStorage.setItem('sanatana_sadhana', JSON.stringify(sadhanaTasks));
  }, [sadhanaTasks]);

  const [musicVisited, setMusicVisited] = useState(currentTab === 'music');
  useEffect(() => { if (currentTab === 'music') setMusicVisited(true); }, [currentTab]);

  const handleTabChange = (tab: NavTab) => {
    if (tab !== currentTab || window.history.state?.sadhanaPractice || window.history.state?.sadhanaView) {
      window.history.pushState({ tab }, '', `#${tab}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo(0, 0);
    }
    if (tab !== 'auth' && user.isLoggedIn) { try { localStorage.setItem('harved_last_tab', tab); } catch {} }
    if (tab !== 'festivals') setSelectedFestivalId(null);
    if (currentTab === 'home' && tab !== 'home') {
      dispatchHomeHeroSession({ type: 'left-home' });
    }
    setCurrentTab(tab);
  };

  const handleHomeAnimationStarted = useCallback(() => {
    dispatchHomeHeroSession({ type: 'animation-started' });
  }, []);

  const handleHomeRevealComplete = useCallback(() => {
    dispatchHomeHeroSession({ type: 'reveal-completed' });
  }, []);

  const handleToggleTask = (taskId: string) => {
    setSadhanaTasks(prev =>
      prev.map(t => (t.id === taskId ? { ...t, completed: !t.completed } : t))
    );
  };

  const handleToggleBookmark = (verseId: string) => {
    setUser(prev => {
      const exists = prev.bookmarks.includes(verseId);
      const updated = exists
        ? prev.bookmarks.filter(id => id !== verseId)
        : [...prev.bookmarks, verseId];
      return { ...prev, bookmarks: updated };
    });
  };

  const handlePreferredReadingLanguageChange = (language: string) => {
    setUser(prev => ({ ...prev, preferred_reading_language: language }));
  };

  const handleReadingProgressChange = (progress: {
    scripture_id: string;
    chapter_id: string;
    verse_number: number;
    language: string;
  }) => {
    setUser(prev => ({ ...prev, reading_progress: progress }));
    void (async () => {
      try {
        const practices = await fetchActiveSadhanaPractices();
        const practice = practices.find(item => item.category === 'scripture_reading');
        if (!practice) return;
        const session = await practiceSessionStore.loadOrStart(practice);
        const restored = restorePracticeProgress(session);
        await practiceSessionStore.save(practice, session, {
          ...restored,
          readingProgress: progress,
        }, 'in_progress');
        window.dispatchEvent(new Event('sadhana-progress'));
      } catch (error) {
        console.error('[Scripture reading progress]', error);
      }
    })();
  };

  const handleSaveNote = (verseId: string, noteText: string) => {
    setUser(prev => ({
      ...prev,
      notes: { ...prev.notes, [verseId]: noteText },
    }));
  };

  const handleSaveGratitude = (blessingText: string) => {
    setUser(prev => ({
      ...prev,
      gratitudeLogs: [
        ...prev.gratitudeLogs,
        { date: new Date().toLocaleDateString(), blessing: blessingText },
      ],
    }));
    // Mark gratitude task as completed
    setSadhanaTasks(prev =>
      prev.map(t => (t.type === 'gratitude' ? { ...t, completed: true } : t))
    );
    return (async () => {
      const practices = await fetchActiveSadhanaPractices();
      const practice = practices.find(item => item.category === 'gratitude');
      if (!practice) throw new Error('Gratitude practice is unavailable.');
      const session = await practiceSessionStore.loadOrStart(practice);
      const restored = restorePracticeProgress(session);
      await practiceSessionStore.save(practice, session, {
        ...restored,
        submittedEntries: restored.submittedEntries + 1,
        reflectionEntries: [...restored.reflectionEntries, blessingText].slice(-100),
        manuallyCompleted: true,
      }, 'completed');
      window.dispatchEvent(new Event('sadhana-progress'));
    })();
  };

  const handleCompleteChanting = (count: number) => {
    setUser(prev => ({ ...prev, chantCount: prev.chantCount + count }));
    if (count > 0) {
      setSadhanaTasks(prev =>
        prev.map(t => (t.type === 'chanting' ? { ...t, completed: true } : t))
      );
    }
  };

  const handleAddCustomTask = (newTask: SadhanaTask) => {
    setSadhanaTasks(prev => [...prev, newTask]);
  };

  const handleMeditationCompleted = (minutes: number) => {
    setSadhanaTasks(prev =>
      prev.map(t => (t.type === 'meditation' ? { ...t, completed: true } : t))
    );
    alert(`Meditation session completed! You dedicated ${minutes} minutes to inner peace.`);
  };

  const handleSignOut = async () => {
    await logout();
    try { localStorage.removeItem('harved_last_tab'); } catch {}
    setIsChantingOpen(false);
    setUser(prev => ({ ...prev, isLoggedIn: false }));
    dispatchHomeHeroSession({ type: 'signed-out' });
    setShowSplash(true);
  };

  const handleSignInSuccess = (userData: Partial<UserProfile>) => {
    setUser(prev => ({ ...prev, ...userData, isLoggedIn: true, title: 'Seeker of Truth' }));
    dispatchHomeHeroSession({
      type: 'authenticated',
      reducedMotion: prefersReducedMotion(),
    });
  };

  const renderActiveTab = () => {
    if (currentTab === 'auth' || !user.isLoggedIn) {
      return (
        <AuthView
          onReplayIntro={() => {
            clearJourney();
            setJourneyMode('register');
            setShowSplash(false);
            setShowTempleJourney(true);
          }}
          onSignInSuccess={handleSignInSuccess}
          onTabChange={handleTabChange}
        />
      );
    }

    if (showTempleMap) {
      return (
        <TempleMapView
          temples={TEMPLES_DATA}
          onTabChange={tab => {
            setShowTempleMap(false);
            handleTabChange(tab);
          }}
        />
      );
    }

    switch (currentTab) {
      case 'home':
        return (
          <HomeView
            user={user}
            streakDays={user.dayStreak}
            onTabChange={handleTabChange}
            onOpenGratitudeModal={() => setIsGratitudeOpen(true)}
            onOpenChantingModal={() => setIsChantingOpen(true)}
            userEmail={user.email}
            readingProgress={user.reading_progress}
            playInitialHeroAnimation={homeHeroSession.animationPending}
            initialRevealPhase={homeHeroSession.revealPhase}
            onHeroAnimationStarted={handleHomeAnimationStarted}
            onRevealComplete={handleHomeRevealComplete}
          />
        );

      case 'library':
        return (
          <ScriptureReader
            bookmarks={user.bookmarks}
            onToggleBookmark={handleToggleBookmark}
            onTabChange={handleTabChange}
            preferredReadingLanguage={user.preferred_reading_language ?? 'en'}
            readingProgress={user.reading_progress ?? null}
            onPreferredLanguageChange={handlePreferredReadingLanguageChange}
            onReadingProgressChange={handleReadingProgressChange}
          />
        );

      case 'sadhana':
        return (
          <SadhanaTracker
            onToggleBookmark={handleToggleBookmark}
            onReadingProgressChange={handleReadingProgressChange}
            tasks={sadhanaTasks}
            user={user}
            onToggleTask={handleToggleTask}
            onOpenGratitudeModal={() => setIsGratitudeOpen(true)}
            onOpenChantingModal={() => setIsChantingOpen(true)}
            onOpenAddTaskModal={() => setIsAddTaskOpen(true)}
            streakDays={user.dayStreak}
            onTabChange={handleTabChange}
          />
        );

      case 'music':
        return null;

      case 'pravachanalu':
        return (
          <PravachanaluView
            onBack={() => handleTabChange('home')}
            onTabChange={handleTabChange}
          />
        );

      case 'meditation':
        return (
          <MeditationView
            onTabChange={handleTabChange}
            onCompleteSession={handleMeditationCompleted}
          />
        );

      case 'explore':
        return (
          <ExploreView
            temples={TEMPLES_DATA}
            events={SPIRITUAL_EVENTS}
            emotions={EMOTION_HEALING_CATEGORIES}
            onOpenTempleMap={() => setShowTempleMap(true)}
            onTabChange={handleTabChange}
          />
        );

      case 'profile':
        return (
          <ProfileView
            user={user}
            onTabChange={handleTabChange}
            onSignOut={handleSignOut}
            onOpenBookmarksModal={() => setIsNotesOpen(true)}
            onOpenNotesModal={() => setIsNotesOpen(true)}
          />
        );

      case 'achievements':
        return (
          <AchievementsView
            user={user}
            onTabChange={handleTabChange}
          />
        );

      case 'festivals':
        if (selectedFestivalId) {
          return (
            <FestivalDetailView
              festivalId={selectedFestivalId}
              occurrenceId={selectedOccurrenceId}
              onBack={() => {
                if (window.history.state?.fromFestivalList) window.history.back();
                else { window.history.replaceState({ tab: 'festivals' }, '', '#festivals'); setSelectedFestivalId(null); setSelectedOccurrenceId(null); }
              }}
            />
          );
        }
        return (
          <FestivalsListView
            onTabChange={handleTabChange}
            onSelectFestival={(festivalId, occurrenceId) => {
              window.history.pushState({ tab: 'festivals', fromFestivalList: true }, '', festivalDetailHash(festivalId, occurrenceId));
              setSelectedFestivalId(festivalId); setSelectedOccurrenceId(occurrenceId ?? null); window.scrollTo(0, 0);
            }}
          />
        );

      case 'notifications':
        return <NotificationsView onTabChange={handleTabChange} userEmail={user.email} />;

      default:
        return (
          <SadhanaTracker
            onToggleBookmark={handleToggleBookmark}
            onReadingProgressChange={handleReadingProgressChange}
            tasks={sadhanaTasks}
            user={user}
            onToggleTask={handleToggleTask}
            onOpenGratitudeModal={() => setIsGratitudeOpen(true)}
            onOpenChantingModal={() => setIsChantingOpen(true)}
            onOpenAddTaskModal={() => setIsAddTaskOpen(true)}
            streakDays={user.dayStreak}
            onTabChange={handleTabChange}
          />
        );
    }
  };

  if (startupError) return <div role="alert" className="min-h-screen grid place-content-center bg-[#0A0A0A] text-[#f2c377] p-5"><p>{startupError}</p><button onClick={() => setRestoreAttempt(n => n + 1)}>Retry</button></div>;
  if (!authReady) return <LoadingShell />;

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#e5e2e1] font-sans selection:bg-[#f2c377]/30">
      {/* Splash Screen */}
      {showSplash && (
        <SplashModal
          onEnter={mode => {
            clearJourney();
            setJourneyMode(mode);
            setShowSplash(false);
            if (!user.isLoggedIn) setCurrentTab('auth');
            setShowTempleJourney(true);
          }}
        />
      )}

      {showTempleJourney && (
        <AuthenticationJourney
          mode={journeyMode}
          onEnter={profile => {
            handleSignInSuccess(profile);
            setShowTempleJourney(false);
            handleTabChange('home');
          }}
          onSwitchToLogin={() => {
            clearJourney();
            setJourneyMode('login');
          }}
        />
      )}

      {/* Main Active View */}
      <main><PageContentBoundary page={currentTab}>{!showSplash && !showTempleJourney && renderActiveTab()}</PageContentBoundary></main>

      {!showSplash && !showTempleJourney && user.isLoggedIn && (musicVisited || currentTab === 'music') && <Suspense fallback={<div className="fixed inset-0 z-40 mx-auto max-w-md bg-[#19120e] p-5 pt-16"><ContentSkeleton kind="albums" /></div>}><DevotionalAudioView userId={user.email} active={currentTab === 'music'} onBack={() => handleTabChange('home')} onProfile={() => handleTabChange('profile')} onNotifications={() => handleTabChange('notifications')} /></Suspense>}

      {!showSplash && !showTempleJourney && user.isLoggedIn && <GlobalAudioPlayer userId={user.email} route={currentTab} />}

      {/* Global Bottom Navigation */}
      {!showSplash && !showTempleJourney && currentTab !== 'auth' && user.isLoggedIn && !showTempleMap && currentTab !== 'festivals' && (
        <BottomNav
          currentTab={currentTab}
          onTabChange={handleTabChange}
          homeRevealState={homeHeroSession.revealPhase}
        />
      )}

      {/* Modals */}
      <Suspense fallback={null}>
      {isGratitudeOpen && <GratitudeModal
        entries={user.gratitudeLogs}
        isOpen={isGratitudeOpen}
        onClose={() => setIsGratitudeOpen(false)}
        onSaveGratitude={handleSaveGratitude}
      />}

      {isChantingOpen && <JapaCounterModal
        preferredLanguage={user.preferred_reading_language}
        isOpen={isChantingOpen}
        onClose={() => setIsChantingOpen(false)}
        onCompleteChanting={handleCompleteChanting}
      />}

      {isAddTaskOpen && <AddTaskModal
        isOpen={isAddTaskOpen}
        onClose={() => setIsAddTaskOpen(false)}
        onAddTask={handleAddCustomTask}
      />}

      {isNotesOpen && <NotesModal
        isOpen={isNotesOpen}
        onClose={() => setIsNotesOpen(false)}
        bookmarks={user.bookmarks}
        allVerses={[]}
        notes={user.notes}
        onSaveNote={handleSaveNote}
        onRemoveBookmark={handleToggleBookmark}
      />}
      </Suspense>
    </div>
  );
}
