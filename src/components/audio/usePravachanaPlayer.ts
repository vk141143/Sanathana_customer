import type { Discourse, PravachanaCategory, PravachanaSpeaker } from '../../services/pravachanaluService';
import { audioManager, type SharedAudioState } from './audioManager';
import { useSharedAudioState } from './useAudioPlayer';
export { fmtSec } from './useAudioPlayer';
export interface PravachanaPlayerState {
  track: Discourse | null;
  queue: Discourse[];
  trackIndex: number;
  album: PravachanaCategory | null;
  speaker: PravachanaSpeaker | null;
  isPlaying: boolean;
  currentSec: number;
  durationSec: number;
  isShuffle: boolean;
  isRepeat: boolean;
  speed: number;
}

export const SPEEDS = [.75, 1, 1.25, 1.5, 2];
export function getPravachanaPlayerState(shared: SharedAudioState): PravachanaPlayerState {
  const context = shared.pravachana;
  return { ...shared, track: context?.queue[shared.trackIndex] ?? null,
    queue: context?.queue ?? [], album: context?.album ?? null, speaker: context?.speaker ?? null };
}
export function usePravachanaPlayer({ includeProgress = true }: { includeProgress?: boolean } = {}) {
  const shared = useSharedAudioState(includeProgress);
  const state = getPravachanaPlayerState(shared);
  return { state, playTrack: audioManager.playPravachana, togglePlay: audioManager.togglePlay,
    seek: audioManager.seek, next: audioManager.next, prev: audioManager.prev, setSpeed: audioManager.setSpeed,
    toggleShuffle: audioManager.toggleShuffle, toggleRepeat: audioManager.toggleRepeat, SPEEDS };
}
