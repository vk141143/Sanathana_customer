import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup } from 'motion/react';
import { audioManager } from './audioManager';
import { useAudioPlayer } from './useAudioPlayer';
import { getPravachanaPlayerState, SPEEDS } from './usePravachanaPlayer';
import { MiniPlayer } from './MiniPlayer';
import { CompactMiniPlayer } from './CompactMiniPlayer';
import { NowPlayingScreen } from './NowPlayingScreen';
import { SourceInformationModal } from './SourceInformationModal';
import { PravachanaPlayerScreen } from '../pravachanalu/PravachanaPlayerScreen';
import { TempleClipDefinition } from './musicUi';
import { observeDocumentAudio } from '../../lib/audioFocus';
import { useAndroidBackHandler } from '../../lib/androidBack';
import './music.css';
import '../pravachanalu.css';

export function GlobalAudioPlayer({ userId, route }: { userId: string; route: string }) {
  const { state } = useAudioPlayer();
  const pravachanaState = getPravachanaPlayerState(audioManager.getSnapshot());
  const favouriteKey = `harived:music:favourites:${userId}`;
  const [favourites, setFavourites] = useState<{ key: string; ids: string[] }>({ key: favouriteKey, ids: [] });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [sourceInfoTrackId, setSourceInfoTrackId] = useState<string | null>(null);
  const sourceInfoTrackIdRef = useRef<string | null>(null);
  const sourceInfoHistoryEntry = useRef(false);
  const previousRoute = useRef(route);
  const lastTrack = useRef<string | null>(null);
  const trackKey = `${state.type}:${state.track?.id}`;
  const animateTrack = lastTrack.current !== trackKey;
  useEffect(() => { if (state.view === 'full' && state.track) lastTrack.current = trackKey; }, [state.view, trackKey]);
  useEffect(() => {
    const stopObserving = observeDocumentAudio();
    const handlePopState = () => {
      if (sourceInfoHistoryEntry.current) {
        sourceInfoHistoryEntry.current = false;
        sourceInfoTrackIdRef.current = null;
        setSourceInfoTrackId(null);
        return;
      }
      audioManager.navigationChanged();
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', audioManager.navigationChanged);
    return () => {
      stopObserving();
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', audioManager.navigationChanged);
      audioManager.stop();
    };
  }, [userId]);
  useEffect(() => {
    if (previousRoute.current !== route) { previousRoute.current = route; audioManager.navigationChanged(); }
  }, [route]);
  useEffect(() => {
    setSaveError(null);
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(favouriteKey) || '[]');
      setFavourites({ key: favouriteKey, ids: Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [] });
    } catch { setFavourites({ key: favouriteKey, ids: [] }); }
  }, [favouriteKey]);
  const ids = favourites.key === favouriteKey ? favourites.ids : [];
  const isFavourite = !!state.track && ids.includes(state.track.id);
  const toggleFavourite = () => {
    if (!state.track) return;
    const next = isFavourite ? ids.filter(id => id !== state.track!.id) : [...ids, state.track.id];
    try { localStorage.setItem(favouriteKey, JSON.stringify(next)); setFavourites({ key: favouriteKey, ids: next }); setSaveError(null); }
    catch { setSaveError('Favourites could not be saved on this device.'); }
  };
  const controls = { onTogglePlay: audioManager.togglePlay, onNext: audioManager.next, onPrev: audioManager.prev,
    onSeek: audioManager.seek, onToggleShuffle: audioManager.toggleShuffle, onToggleRepeat: audioManager.toggleRepeat,
    onMinimise: audioManager.collapse };
  const closeSourceInfo = useCallback(() => {
    if (!sourceInfoHistoryEntry.current) return;
    sourceInfoTrackIdRef.current = null;
    setSourceInfoTrackId(null);
    window.history.back();
  }, []);
  const openSourceInfo = useCallback((trackId: string) => {
    if (state.track?.id !== trackId || sourceInfoHistoryEntry.current) return;
    window.history.pushState({ ...window.history.state, sourceInfoTrackId: trackId }, '');
    sourceInfoHistoryEntry.current = true;
    sourceInfoTrackIdRef.current = trackId;
    setSourceInfoTrackId(trackId);
  }, [state.track?.id]);
  useAndroidBackHandler(() => {
    if (sourceInfoTrackIdRef.current) {
      closeSourceInfo();
      return true;
    }
    if (state.view === 'full') {
      audioManager.collapse();
      return true;
    }
    return false;
  }, state.view === 'full' || !!sourceInfoTrackId, 1050);
  useEffect(() => {
    if (sourceInfoTrackIdRef.current && state.track?.id !== sourceInfoTrackIdRef.current) closeSourceInfo();
  }, [closeSourceInfo, state.track?.id]);
  return <div className="global-audio-player"><TempleClipDefinition /><LayoutGroup id="harived-global-player">
    <AnimatePresence initial={false}>
      {state.track && (state.view === 'full'
        ? state.type === 'pravachana'
          ? <PravachanaPlayerScreen key="pravachana-player" {...controls} state={pravachanaState} onSetSpeed={audioManager.setSpeed} speeds={SPEEDS} animateTrack={animateTrack} error={state.error} />
          : <NowPlayingScreen key="music-player" {...controls} playerState={state} isFavourite={isFavourite} onToggleFavourite={toggleFavourite} showFavourite={state.type !== 'chant'} onOpenSourceInfo={openSourceInfo} saveError={saveError} animateEntrance={false} animateTrack={animateTrack} categoryContext={false} />
        : state.view === 'compact'
          ? <CompactMiniPlayer key="compact-player" playerState={state} onTogglePlay={audioManager.togglePlay} onNext={audioManager.next} onPrev={audioManager.prev} onCollapse={audioManager.collapse} onExpand={audioManager.open} onStop={audioManager.stop} />
          : <MiniPlayer key="floating-player" playerState={state} userId={userId} route={route} onExpand={audioManager.openCompact} />)}
    </AnimatePresence>
  </LayoutGroup>
    {sourceInfoTrackId && sourceInfoTrackId === state.track?.id && state.track && <SourceInformationModal trackId={sourceInfoTrackId} trackTitle={state.track.title} onClose={closeSourceInfo} />}
  </div>;
}
