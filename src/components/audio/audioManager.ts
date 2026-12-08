import type { SupabaseAlbum } from './useSupabaseAudio';
import type { PlayerState } from './useAudioPlayer';
import type { Discourse, PravachanaCategory, PravachanaSpeaker } from '../../services/pravachanaluService';
import { claimAudioFocus, registerAudioFocus } from '../../lib/audioFocus';

export interface SharedAudioState extends PlayerState {
  type: 'music' | 'pravachana' | 'chant' | null;
  loading: boolean;
  view: 'circle' | 'compact' | 'full';
  speed: number;
  chantVolume: number;
  autoPlayNext: boolean;
  pravachana: { queue: Discourse[]; album: PravachanaCategory; speaker: PravachanaSpeaker } | null;
}
const empty = (): SharedAudioState => ({ type: null, album: null, track: null, trackIndex: 0,
  isPlaying: false, currentSec: 0, durationSec: 0, isShuffle: false, isRepeat: false,
  error: null, loading: false, view: 'circle', speed: 1, chantVolume: 1, autoPlayNext: true, pravachana: null });

// A single lazily-created element outlives route components. No hook owns media.
export class AudioManager {
  private audio: HTMLAudioElement | null = null;
  private state = empty();
  private listeners = new Set<() => void>();
  private progressListeners = new Set<() => void>();
  private progress = { currentSec: 0, durationSec: 0 };
  private removeEvents = () => {};
  private request = 0;
  private fullReturnView: 'circle' | 'compact' = 'circle';
  constructor(private createAudio = () => new Audio()) {}
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getProgressSnapshot = () => this.progress;
  subscribeProgress = (listener: () => void) => {
    this.progressListeners.add(listener);
    return () => { this.progressListeners.delete(listener); };
  };
  private update = (patch: Partial<SharedAudioState>, progressOnly = false) => {
    const changed = Object.keys(patch).some(key =>
      this.state[key as keyof SharedAudioState] !== patch[key as keyof SharedAudioState]);
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    if ('currentSec' in patch || 'durationSec' in patch) {
      this.progress = { currentSec: this.state.currentSec, durationSec: this.state.durationSec };
      this.progressListeners.forEach(listener => listener());
    }
    if (!progressOnly) this.listeners.forEach(listener => listener());
  };
  private element() {
    if (!this.audio) {
      this.audio = registerAudioFocus(this.createAudio());
    }
    return this.audio;
  }
  private bind(audio: HTMLAudioElement, generation: number) {
    this.removeEvents();
    const valid = () => generation === this.request && !!audio.getAttribute('src');
    const events = {
      timeupdate: () => { if (valid() && audio.readyState >= 1) this.update({ currentSec: audio.currentTime }, true); },
      loadedmetadata: () => { if (valid() && audio.readyState >= 1) this.update({ durationSec: Number.isFinite(audio.duration) ? audio.duration : 0 }, true); },
      playing: () => { if (valid() && !audio.paused) this.update({ isPlaying: true, loading: false, error: null }); },
      waiting: () => { if (valid() && !audio.paused) this.update({ loading: true }); },
      pause: () => { if (valid() && audio.paused) this.update({ isPlaying: false, loading: false }); },
      error: () => { if (valid() && audio.error) this.update({ isPlaying: false, loading: false, error: 'This audio could not load. Please try again.' }); },
      ended: () => {
        if (!valid() || !audio.ended) return;
        if (this.state.isRepeat) { audio.currentTime = 0; this.resume(); }
        else if (this.state.type === 'chant' &&
          (!this.state.autoPlayNext || (this.state.album?.tracks?.length ?? 0) <= 1)) {
          this.update({ isPlaying: false, loading: false });
        }
        else this.next();
      },
    };
    Object.entries(events).forEach(([name, handler]) => audio.addEventListener(name, handler));
    this.removeEvents = () => Object.entries(events).forEach(([name, handler]) => audio.removeEventListener(name, handler));
  }
  private select(album: SupabaseAlbum, index: number, type: SharedAudioState['type'], pravachana: SharedAudioState['pravachana']) {
    const track = album.tracks?.[index];
    if (!track) return;
    if (this.state.type === type && this.state.track?.id === track.id && this.state.track.audio_url === track.audio_url) {
      if (!this.state.isPlaying && !this.state.loading) this.resume();
      return;
    }
    const audio = this.element();
    audio.volume = type === 'chant' ? this.state.chantVolume : 1;
    ++this.request;
    this.removeEvents();
    audio.pause();
    claimAudioFocus(audio);
    audio.src = track.audio_url;
    audio.playbackRate = type === 'pravachana' ? this.state.speed : 1;
    this.update({ type, album, track, trackIndex: index, pravachana, currentSec: 0, durationSec: 0,
      isPlaying: false, loading: true, error: null });
    this.bind(audio, this.request);
    this.resume();
  }
  play = (album: SupabaseAlbum, index: number) => this.select(album, index, 'music', null);
  playChant = (album: SupabaseAlbum, index = 0) => this.select(album, index, 'chant', null);
  playPravachana = (queue: Discourse[], index: number, album: PravachanaCategory, speaker: PravachanaSpeaker) => {
    const collection: SupabaseAlbum = { id: album.id, title: album.name, artist: speaker.name,
      description: album.description, cover_url: album.thumbnail_url || speaker.profile_image_url || '',
      status: 'Public', track_count: queue.length, tracks: queue.map(track => ({ id: track.id,
        title: track.title, artist: speaker.name, album_id: album.id, language: track.language,
        duration: String(track.duration_seconds), is_premium: false, audio_url: track.audio_url,
        cover_url: track.thumbnail_url || undefined, status: 'Active' })) };
    this.select(collection, index, 'pravachana', { queue, album, speaker });
  };
  resume = () => {
    const audio = this.audio;
    if (!audio || !this.state.track) return;
    claimAudioFocus(audio);
    const generation = this.request;
    this.update({ loading: true, error: null });
    void audio.play().catch((error: Error) => {
      if (generation !== this.request || error.name === 'AbortError') return;
      this.update({ isPlaying: false, loading: false, error: 'This audio could not play. Tap play to try again.' });
    });
  };
  pause = () => { this.audio?.pause(); this.update({ isPlaying: false, loading: false }); };
  togglePlay = () => { if (this.audio && (!this.audio.paused || this.state.loading)) this.pause(); else this.resume(); };
  seek = (sec: number) => {
    if (!this.audio || !Number.isFinite(sec) || !Number.isFinite(this.audio.duration)) return;
    const position = Math.min(this.audio.duration, Math.max(0, sec));
    this.audio.currentTime = position;
    this.update({ currentSec: position }, true);
  };
  private move(index: number) {
    const { album, type, pravachana } = this.state;
    if (album) this.select(album, index, type, pravachana);
  }
  next = () => {
    const count = this.state.album?.tracks?.length || 0;
    if (!count) return;
    if (count === 1) { this.seek(0); this.resume(); return; }
    const offset = this.state.isShuffle ? 1 + Math.floor(Math.random() * (count - 1)) : 1;
    this.move((this.state.trackIndex + offset) % count);
  };
  prev = () => {
    const count = this.state.album?.tracks?.length || 0;
    if (!count) return;
    if (this.state.type === 'pravachana' && this.state.currentSec > 3 || count === 1) { this.seek(0); return; }
    this.move((this.state.trackIndex - 1 + count) % count);
  };
  toggleShuffle = () => this.update({ isShuffle: !this.state.isShuffle });
  toggleRepeat = () => this.update({ isRepeat: !this.state.isRepeat });
  setRepeat = (isRepeat: boolean) => this.update({ isRepeat });
  setAutoPlayNext = (autoPlayNext: boolean) => this.update({ autoPlayNext });
  setChantVolume = (volume: number) => {
    if (!Number.isFinite(volume)) return;
    const chantVolume = Math.min(1, Math.max(0, volume));
    if (this.audio && this.state.type === 'chant') this.audio.volume = chantVolume;
    this.update({ chantVolume });
  };
  setSpeed = (speed: number) => {
    if (![.75, 1, 1.25, 1.5, 2].includes(speed)) return;
    if (this.audio && this.state.type === 'pravachana') this.audio.playbackRate = speed;
    this.update({ speed });
  };
  open = () => {
    if (!this.state.track || this.state.view === 'full') return;
    this.fullReturnView = this.state.view;
    if (typeof window !== 'undefined') {
      window.history.pushState({ ...window.history.state, globalAudioPlayer: true }, '');
    }
    this.update({ view: 'full' });
  };
  openCompact = () => {
    if (this.state.track && this.state.view === 'circle') this.update({ view: 'compact' });
  };
  collapse = () => {
    if (this.state.view === 'full') {
      this.update({ view: this.fullReturnView });
      if (typeof window !== 'undefined' && window.history.state?.globalAudioPlayer) window.history.back();
    } else if (this.state.view === 'compact') {
      this.update({ view: 'circle' });
    }
  };
  navigationChanged = () => {
    if (this.state.view === 'full') this.update({ view: this.fullReturnView });
  };
  stop = () => {
    ++this.request;
    this.removeEvents();
    if (this.audio) { this.audio.pause(); this.audio.removeAttribute('src'); this.audio.load(); }
    this.update(empty());
  };
}
export const audioManager = new AudioManager();
