import assert from 'node:assert/strict';
import test from 'node:test';
import { AudioManager } from '../src/components/audio/audioManager';
import {
  clampPlayerPosition,
  normalizePlayerPosition,
  positionFromNormalized,
  type PlayerPositionBounds,
} from '../src/components/audio/floatingPlayerPosition';
import type { SupabaseAlbum } from '../src/components/audio/useSupabaseAudio';
import type { Discourse, PravachanaCategory, PravachanaSpeaker } from '../src/services/pravachanaluService';

class FakeAudio extends EventTarget {
  currentTime = 0;
  duration = 90;
  readyState = 1;
  paused = true;
  ended = false;
  error: MediaError | null = null;
  playbackRate = 1;
  playCalls = 0;
  pendingPlays: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
  private source = '';

  get src() { return this.source; }
  set src(value: string) { this.source = value; }
  getAttribute(name: string) { return name === 'src' ? this.source || null : null; }
  removeAttribute(name: string) { if (name === 'src') this.source = ''; }
  load() { this.readyState = 0; }
  play() {
    this.playCalls += 1;
    this.paused = false;
    return new Promise<void>((resolve, reject) => this.pendingPlays.push({ resolve, reject }));
  }
  pause() {
    if (this.paused) return;
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }
}

const makeAlbum = (): SupabaseAlbum => ({
  id: 'music-album',
  title: 'Music Collection',
  artist: 'Harived',
  description: '',
  cover_url: 'https://example.test/music-art.jpg',
  status: 'Public',
  track_count: 1,
  tracks: [{
    id: 'music-track',
    title: 'Music Track',
    artist: 'Harived',
    album_id: 'music-album',
    language: 'en',
    duration: '90',
    is_premium: false,
    audio_url: 'https://example.test/music.mp3',
    status: 'Active',
  }],
});

const makePravachana = (): { discourse: Discourse; album: PravachanaCategory; speaker: PravachanaSpeaker } => ({
  discourse: {
    id: 'pravachana-track',
    title: 'Pravachana Track',
    description: '',
    short_description: '',
    audio_url: 'https://example.test/pravachana.mp3',
    thumbnail_url: null,
    duration_seconds: 90,
    language: 'en',
    category_id: 'category-1',
    speaker_id: 'speaker-1',
    is_featured: false,
    display_order: 0,
    episode_number: null,
    tags: null,
  },
  album: { id: 'category-1', name: 'Discourses', description: '', thumbnail_url: null },
  speaker: { id: 'speaker-1', name: 'Teacher', profile_image_url: null, biography: '' },
});

test('switching from Music to Pravachana reuses one audio source and ignores stale play rejection', async () => {
  const audio = new FakeAudio();
  let audioCreations = 0;
  const manager = new AudioManager(() => {
    audioCreations += 1;
    return audio as unknown as HTMLAudioElement;
  });
  const music = makeAlbum();
  const pravachana = makePravachana();

  manager.play(music, 0);
  const stalePlay = audio.pendingPlays[0];
  manager.playPravachana([pravachana.discourse], 0, pravachana.album, pravachana.speaker);
  assert.equal(manager.getSnapshot().type, 'pravachana');
  assert.equal(manager.getSnapshot().track?.id, pravachana.discourse.id);
  manager.play(music, 0);
  stalePlay.reject(new Error('Superseded playback failed'));
  await Promise.resolve();

  assert.equal(audioCreations, 1);
  assert.equal(audio.src, music.tracks?.[0].audio_url);
  assert.equal(manager.getSnapshot().type, 'music');
  assert.equal(manager.getSnapshot().track?.id, music.tracks?.[0].id);
  assert.equal(manager.getSnapshot().error, null);
  manager.stop();
});

test('playback progress notifies progress subscribers without rerendering state-only subscribers', () => {
  const audio = new FakeAudio();
  const manager = new AudioManager(() => audio as unknown as HTMLAudioElement);
  let stateNotifications = 0;
  let progressNotifications = 0;
  const unsubscribeState = manager.subscribe(() => { stateNotifications += 1; });
  const unsubscribeProgress = manager.subscribeProgress(() => { progressNotifications += 1; });

  manager.play(makeAlbum(), 0);
  const stateBaseline = stateNotifications;
  const progressBaseline = progressNotifications;
  audio.currentTime = 24;
  audio.dispatchEvent(new Event('timeupdate'));

  assert.equal(manager.getSnapshot().currentSec, 24);
  assert.equal(manager.getProgressSnapshot().currentSec, 24);
  assert.equal(stateNotifications, stateBaseline);
  assert.equal(progressNotifications, progressBaseline + 1);

  unsubscribeState();
  unsubscribeProgress();
  manager.stop();
});

test('player view transitions preserve the compact or circle return state', () => {
  const audio = new FakeAudio();
  const manager = new AudioManager(() => audio as unknown as HTMLAudioElement);
  manager.play(makeAlbum(), 0);

  assert.equal(manager.getSnapshot().view, 'circle');
  manager.openCompact();
  assert.equal(manager.getSnapshot().view, 'compact');
  manager.open();
  assert.equal(manager.getSnapshot().view, 'full');
  manager.collapse();
  assert.equal(manager.getSnapshot().view, 'compact');
  manager.collapse();
  assert.equal(manager.getSnapshot().view, 'circle');
  manager.open();
  manager.navigationChanged();
  assert.equal(manager.getSnapshot().view, 'circle');
  manager.stop();
});

test('floating player positions clamp and round-trip within measured bounds', () => {
  const bounds: PlayerPositionBounds = { minLeft: 12, maxLeft: 320, minTop: 16, maxTop: 620 };
  assert.deepEqual(clampPlayerPosition({ left: 500, top: -20 }, bounds), { left: 320, top: 16 });

  const normalized = normalizePlayerPosition({ left: 166, top: 318 }, bounds);
  const restored = positionFromNormalized(normalized, bounds);
  assert.ok(Math.abs(restored.left - 166) < 1e-9);
  assert.ok(Math.abs(restored.top - 318) < 1e-9);
});
