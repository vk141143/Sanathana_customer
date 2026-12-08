import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { SupabaseAlbum, useSupabaseAudio } from './useSupabaseAudio';
import { useAudioPlayer } from './useAudioPlayer';
import { useAndroidBackHandler } from '../../lib/androidBack';
import { AudioAlbumsScreen } from './AudioAlbumsScreen';
import { AudioAlbumDetail } from './AudioAlbumDetail';
import { audioManager } from './audioManager';
import { MusicHomeScreen } from './MusicHomeScreen';
import { MusicCategory, MusicCategoryBounds, TrackSkeleton, TempleClipDefinition } from './musicUi';
import './music.css';
type MusicRoute = { screen: 'home' | 'albums' | 'detail'; albumId?: string; categoryEntryId?: number; detailEntryId?: number; player?: boolean };
type CategoryTransitionPhase = 'forward' | 'settled' | 'reversePending' | 'reverse';
interface CategoryTransition {
  category: MusicCategory;
  entryId: number;
  icon: string;
  source: MusicCategoryBounds;
  destination: MusicCategoryBounds;
  phase: CategoryTransitionPhase;
}
const measureBounds = (element: Element): MusicCategoryBounds => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
};
const readRoute = (): MusicRoute => window.history.state?.musicRoute ?? { screen: 'home' };
interface Props { userId?: string; onBack: () => void; active?: boolean; onProfile?: () => void; onNotifications?: () => void; }
export const DevotionalAudioView: React.FC<Props> = ({ userId = 'device', active = true }) => {
  const [route, setRoute] = useState<MusicRoute>(readRoute);
  const routeRef = useRef(route);
  const enteredRoutes = useRef(new Set<string>());
  const [homeEntryCycle, setHomeEntryCycle] = useState(0);
  const routeKey = `${route.screen}:${route.albumId ?? ''}:${route.player ? 'player' : ''}:${route.categoryEntryId ?? ''}:${route.detailEntryId ?? ''}:${route.screen === 'home' ? homeEntryCycle : ''}`;
  const animateRoute = !enteredRoutes.current.has(routeKey);
  const [category, setCategory] = useState<MusicCategory>('All');
  const [categoryTransition, setCategoryTransition] = useState<CategoryTransition | null>(null);
  const categoryTransitionRef = useRef<CategoryTransition | null>(null);
  const categoryEntrySequence = useRef(route.categoryEntryId ?? 0);
  const detailEntrySequence = useRef(route.detailEntryId ?? 0);
  const categoryIconRefs = useRef<Partial<Record<MusicCategory, HTMLImageElement>>>({});
  const categoryDestinationRef = useRef<HTMLSpanElement>(null);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const reducedMotion = useReducedMotion();
  const setTransition = (transition: CategoryTransition | null) => {
    categoryTransitionRef.current = transition;
    setCategoryTransition(transition);
  };
  const [search, setSearch] = useState('');
  const previousActive = useRef(active);
  useEffect(() => {
    if (previousActive.current === active) return;
    previousActive.current = active;
    const homeRoute: MusicRoute = { screen: 'home' };
    routeRef.current = homeRoute;
    setRoute(homeRoute);
    setTransition(null);
    setCategory('All');
    setSearch('');
    if (active) setHomeEntryCycle(cycle => cycle + 1);
  }, [active]);
  const scrollContainer = useRef<HTMLDivElement>(null);
  const scrollPositions = useRef<Record<string, number>>({});
  useLayoutEffect(() => {
    const element = scrollContainer.current;
    if (!element) return;
    const key = `${route.screen}:${route.albumId ?? ''}`;
    element.scrollTop = scrollPositions.current[key] ?? 0;
    return () => { scrollPositions.current[key] = element.scrollTop; };
  }, [route.screen, route.albumId]);
  const { albums, loading, error, retry } = useSupabaseAudio();
  const { state, play, togglePlay, seek, next, prev, toggleShuffle, toggleRepeat } = useAudioPlayer({
    includeProgress: active && route.screen === 'home',
  });
  useEffect(() => { enteredRoutes.current.add(routeKey); }, [routeKey]);
  useEffect(() => {
    const back = () => {
      if (window.location.hash !== '#music') {
        const homeRoute: MusicRoute = { screen: 'home' };
        routeRef.current = homeRoute;
        setRoute(homeRoute);
        setTransition(null);
        setCategory('All');
        setSearch('');
        return;
      }
      const nextRoute = readRoute();
      const previousRoute = routeRef.current;
      const transition = categoryTransitionRef.current;
      if (previousRoute.screen === 'albums' && nextRoute.screen === 'home' && transition) {
        setTransition({ ...transition, phase: 'reversePending' });
      }
      routeRef.current = nextRoute;
      setRoute(nextRoute);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const navigate = (nextRoute: MusicRoute) => {
    window.history.pushState({ ...window.history.state, tab: 'music', musicRoute: nextRoute }, '', '#music');
    routeRef.current = nextRoute;
    setRoute(nextRoute);
  };
  const goBack = () => window.history.back();
  useAndroidBackHandler(() => {
    if (!active || routeRef.current.screen === 'home') return false;
    goBack();
    return true;
  }, active && route.screen !== 'home', 700);
  const registerCategoryIcon = (value: MusicCategory, icon: HTMLImageElement | null) => {
    if (icon) {
      categoryIconRefs.current[value] = icon;
      if (routeRef.current.screen === 'home' && categoryTransitionRef.current?.phase === 'reversePending') {
        setLayoutVersion(version => version + 1);
      }
    }
    else delete categoryIconRefs.current[value];
  };
  const browseCategory = (value: MusicCategory, sourceIcon?: HTMLImageElement, bounds?: MusicCategoryBounds) => {
    if (categoryTransitionRef.current) return;
    const icon = sourceIcon ?? categoryIconRefs.current[value];
    const destination = categoryDestinationRef.current;
    const entryId = ++categoryEntrySequence.current;
    if (icon && destination) {
      const rect = bounds ?? icon.getBoundingClientRect();
      const destinationBounds = measureBounds(destination);
      if (destinationBounds.width > 0 && destinationBounds.height > 0) {
        setTransition({
          category: value,
          entryId,
          icon: icon.getAttribute('src') ?? icon.src,
          source: bounds ?? { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          destination: destinationBounds,
          phase: 'forward',
        });
        setCategory(value);
        setSearch('');
        return;
      }
    }
    setCategory(value);
    setSearch('');
    navigate({ screen: 'albums', categoryEntryId: entryId });
  };
  const onCategoryAnimationComplete = () => {
    const transition = categoryTransitionRef.current;
    if (!transition) return;
    if (transition.phase === 'forward') {
      setTransition({ ...transition, phase: 'settled' });
      navigate({ screen: 'albums', categoryEntryId: transition.entryId });
    } else if (transition.phase === 'reverse') {
      setTransition(null);
    }
  };
  useLayoutEffect(() => {
    const transition = categoryTransitionRef.current;
    if (route.screen !== 'home' || transition?.phase !== 'reversePending') return;
    const source = categoryIconRefs.current[transition.category];
    if (!source) return;
    const destination = categoryDestinationRef.current;
    if (!destination) return;
    setTransition({
      ...transition,
      source: measureBounds(source),
      destination: measureBounds(destination),
      phase: 'reverse',
    });
  }, [route.screen, categoryTransition?.phase, layoutVersion]);
  useEffect(() => {
    if (!categoryTransition) return;
    let frame = 0;
    const updateBounds = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const current = categoryTransitionRef.current;
        const destination = categoryDestinationRef.current;
        if (!current || !destination) return;
        const destinationBounds = measureBounds(destination);
        const icon = categoryIconRefs.current[current.category];
        const source = routeRef.current.screen === 'home' && icon ? measureBounds(icon) : current.source;
        if (source.left === current.source.left && source.top === current.source.top &&
            source.width === current.source.width && source.height === current.source.height &&
            destinationBounds.left === current.destination.left && destinationBounds.top === current.destination.top &&
            destinationBounds.width === current.destination.width && destinationBounds.height === current.destination.height) return;
        setTransition({ ...current, source, destination: destinationBounds });
      });
    };
    const sourceIcon = categoryIconRefs.current[categoryTransition.category];
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateBounds);
    if (observer) {
      if (categoryDestinationRef.current) observer.observe(categoryDestinationRef.current);
      if (sourceIcon) observer.observe(sourceIcon);
    }
    window.addEventListener('resize', updateBounds);
    window.visualViewport?.addEventListener('resize', updateBounds);
    scrollContainer.current?.addEventListener('scroll', updateBounds, { passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', updateBounds);
      window.visualViewport?.removeEventListener('resize', updateBounds);
      scrollContainer.current?.removeEventListener('scroll', updateBounds);
    };
  }, [categoryTransition?.category, categoryTransition?.phase, route.screen, layoutVersion]);
  const isCategoryTransitioning = () => {
    const phase = categoryTransitionRef.current?.phase;
    return phase === 'forward' || phase === 'reversePending' || phase === 'reverse';
  };
  const selectAlbum = (album: SupabaseAlbum) => {
    if (isCategoryTransitioning()) return;
    navigate({ screen: 'detail', albumId: album.id, detailEntryId: ++detailEntrySequence.current });
  };
  const selectedAlbum = albums.find(a => a.id === route.albumId);
  const openPlayer = () => { if (!isCategoryTransitioning()) audioManager.open(); };
  const playTrack = (index: number) => {
    if (!selectedAlbum) return;
    if (state.type === 'music' && state.album?.id === selectedAlbum.id && state.trackIndex === index) { if (!state.isPlaying) togglePlay(); }
    else play(selectedAlbum, index);
  };
  const categoryIcon = categoryTransition?.icon ?? categoryIconRefs.current[category]?.getAttribute('src') ?? '/albums.png';
  const sharedIconVisible = !!categoryTransition;
  const transitionSource = categoryTransition?.source;
  const destination = categoryTransition?.destination;
  const transitionSourceLeft = transitionSource ? transitionSource.left + (transitionSource.width - 44) / 2 : 0;
  const transitionSourceTop = transitionSource ? transitionSource.top + (transitionSource.height - 44) / 2 : 0;
  const categoryMotionActive = !!categoryTransition && categoryTransition.phase !== 'settled';
  return <div hidden={!active} className="music-theme">
    <span ref={categoryDestinationRef} className="music-transition-anchor" aria-hidden="true" />
    <div className={`music-shell${categoryMotionActive ? ' music-shell-transitioning' : ''}`} ref={scrollContainer} inert={state.view === 'full'}>
      <AnimatePresence mode="wait" initial={false}>
        {route.screen === 'home' && <MusicHomeScreen key="home" albums={albums} loading={loading} error={error} playerState={state} animateEntrance={animateRoute} entranceCycle={homeEntryCycle} onRetry={retry} onBrowse={browseCategory} onRegisterCategoryIcon={registerCategoryIcon} activeCategory={categoryTransition?.category ?? null} transitionPhase={categoryTransition?.phase ?? null} onSelectAlbum={selectAlbum} onPlay={album => { if (isCategoryTransitioning()) return; play(album, 0); selectAlbum(album); audioManager.open(); }} onResume={() => { if (isCategoryTransitioning()) return; if (!state.isPlaying) togglePlay(); openPlayer(); }} />}
        {route.screen === 'albums' && <AudioAlbumsScreen key={`albums:${route.categoryEntryId ?? 'direct'}`} albums={albums} loading={loading} error={error} onRetry={retry} onSelectAlbum={selectAlbum} onBack={goBack} search={search} onSearch={setSearch} category={category} onCategory={setCategory} categoryIcon={categoryIcon} sharedIconVisible={sharedIconVisible} animateEntrance={animateRoute} />}
        {route.screen === 'detail' && selectedAlbum && <AudioAlbumDetail key={`detail:${selectedAlbum.id}`} album={selectedAlbum} playerState={state} onPlayTrack={playTrack} onBack={goBack} onOpenPlayer={openPlayer} animateEntrance={animateRoute} onShuffle={() => { if (!state.isShuffle) toggleShuffle(); play(selectedAlbum, Math.floor(Math.random() * (selectedAlbum.tracks?.length || 1))); openPlayer(); }} />}
        {route.screen === 'detail' && !selectedAlbum && <section className="music-page" key="missing-album"><button className="music-secondary" onClick={goBack}>Back to Music Albums</button>{loading ? <TrackSkeleton /> : <div className="music-empty" role={error ? 'alert' : undefined}><h1>{error ? 'Unable to load this album' : 'Album unavailable'}</h1><p>{error ? 'Please try again.' : 'This collection is no longer published.'}</p>{error && <button onClick={retry}>Try again</button>}</div>}</section>}
      </AnimatePresence>
    </div>
    {categoryTransition && transitionSource && destination && <motion.div key={categoryTransition.category} className="music-shared-category-glass"
      initial={{ x: transitionSourceLeft, y: transitionSourceTop }}
      animate={categoryTransition.phase === 'reverse' ? { x: transitionSourceLeft, y: transitionSourceTop } : { x: destination.left, y: destination.top }}
      transition={{ duration: reducedMotion ? 0 : categoryTransition.phase === 'reverse' ? .9 : categoryTransition.phase === 'forward' ? 1 : 0, ease: [.42, 0, .58, 1] }}
      onAnimationComplete={onCategoryAnimationComplete}>
      <motion.span className="music-shared-category-glass-panel" aria-hidden="true"
        initial={{ opacity: 0, scale: .72 }}
        animate={{ opacity: categoryTransition.phase === 'reverse' ? 0 : 1, scale: categoryTransition.phase === 'reverse' ? .72 : 1 }}
        transition={{ duration: reducedMotion ? 0 : categoryTransition.phase === 'reverse' ? .9 : 1, ease: [.42, 0, .58, 1] }} />
      <motion.img src={categoryTransition.icon} alt="" aria-hidden="true"
        initial={{ scale: 1, opacity: 1 }}
        animate={{
          scale: categoryTransition.phase === 'reverse' ? [1.2, 1.08, 1] : [1, 1.08, 1.2],
          opacity: [1, .97, 1],
        }}
        transition={{ duration: reducedMotion ? 0 : categoryTransition.phase === 'reverse' ? .9 : 1, ease: [.42, 0, .58, 1] }} />
    </motion.div>}
  </div>;
};
