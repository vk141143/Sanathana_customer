import { useSyncExternalStore } from 'react';
import type { SupabaseAlbum, SupabaseTrack } from './useSupabaseAudio';
import { audioManager, type SharedAudioState } from './audioManager';
export interface PlayerState {
  album: SupabaseAlbum | null;
  track: SupabaseTrack | null;
  trackIndex: number;
  isPlaying: boolean;
  currentSec: number;
  durationSec: number;
  isShuffle: boolean;
  isRepeat: boolean;
  error?: string | null;
}

const emptyProgress = { currentSec: 0, durationSec: 0 };
const subscribeNothing = () => () => {};
const getEmptyProgress = () => emptyProgress;

export function useSharedAudioState(includeProgress = true): SharedAudioState {
  const state = useSyncExternalStore(audioManager.subscribe, audioManager.getSnapshot);
  const progress = useSyncExternalStore(
    includeProgress ? audioManager.subscribeProgress : subscribeNothing,
    includeProgress ? audioManager.getProgressSnapshot : getEmptyProgress,
    includeProgress ? audioManager.getProgressSnapshot : getEmptyProgress,
  );
  return includeProgress ? { ...state, ...progress } : state;
}

export function useAudioPlayer({ includeProgress = true }: { includeProgress?: boolean } = {}) {
  const state = useSharedAudioState(includeProgress);
  return { state, play: audioManager.play, togglePlay: audioManager.togglePlay, seek: audioManager.seek,
    next: audioManager.next, prev: audioManager.prev, toggleShuffle: audioManager.toggleShuffle,
    toggleRepeat: audioManager.toggleRepeat };
}

export function fmtSec(s: number) {
  const safe = Number.isFinite(s) ? Math.max(0, s) : 0;
  return `${Math.floor(safe / 60)}:${Math.floor(safe % 60).toString().padStart(2, '0')}`;
}
