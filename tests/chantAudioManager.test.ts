import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AudioManager } from '../src/components/audio/audioManager';
import type { SupabaseAlbum } from '../src/components/audio/useSupabaseAudio';

class FakeAudio extends EventTarget {
  src = '';
  currentTime = 0;
  duration = 30;
  paused = true;
  ended = false;
  readyState = 1;
  volume = 1;
  playbackRate = 1;
  error: MediaError | null = null;

  getAttribute(name: string): string | null {
    return name === 'src' ? this.src || null : null;
  }

  removeAttribute(name: string): void {
    if (name === 'src') this.src = '';
  }

  load(): void {}

  play(): Promise<void> {
    this.paused = false;
    this.ended = false;
    this.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }

  finish(): void {
    this.ended = true;
    this.currentTime = this.duration;
    this.paused = true;
    this.dispatchEvent(new Event('ended'));
  }
}

function album(): SupabaseAlbum {
  return {
    id: 'chapter-1',
    title: 'Scripture',
    artist: 'Chapter',
    description: '',
    cover_url: '',
    status: 'Public',
    track_count: 2,
    tracks: [1, 2].map(number => ({
      id: `sloka-${number}`,
      title: `Sloka ${number}`,
      artist: 'Scripture',
      album_id: 'chapter-1',
      language: 'sa',
      duration: '30',
      is_premium: false,
      audio_url: `https://audio.example/sloka-${number}.mp3`,
      status: 'Active',
    })),
  };
}

test('Chant playback is shared, supports volume, and stops when auto-next is disabled', async () => {
  const media = new FakeAudio();
  const manager = new AudioManager(() => media as unknown as HTMLAudioElement);
  const queue = album();
  manager.setChantVolume(0.35);
  manager.setAutoPlayNext(false);
  manager.playChant(queue, 0);

  await Promise.resolve();
  assert.equal(manager.getSnapshot().type, 'chant');
  assert.equal(manager.getSnapshot().track?.id, 'sloka-1');
  assert.equal(media.volume, 0.35);

  media.finish();
  assert.equal(manager.getSnapshot().trackIndex, 0);
  assert.equal(manager.getSnapshot().isPlaying, false);
  manager.stop();
});

test('Chant auto-next advances the shared queue when enabled', async () => {
  const media = new FakeAudio();
  const manager = new AudioManager(() => media as unknown as HTMLAudioElement);
  manager.setAutoPlayNext(true);
  manager.playChant(album(), 0);
  await Promise.resolve();

  media.finish();
  await Promise.resolve();
  assert.equal(manager.getSnapshot().trackIndex, 1);
  assert.equal(manager.getSnapshot().track?.id, 'sloka-2');
  assert.equal(manager.getSnapshot().isPlaying, true);
  manager.stop();
});

test('a single Chant track does not loop when auto-next is enabled', async () => {
  const media = new FakeAudio();
  const manager = new AudioManager(() => media as unknown as HTMLAudioElement);
  const singleTrack = album();
  singleTrack.tracks = [singleTrack.tracks![0]];
  singleTrack.track_count = 1;
  manager.setAutoPlayNext(true);
  manager.playChant(singleTrack, 0);
  await Promise.resolve();

  media.finish();
  assert.equal(manager.getSnapshot().isPlaying, false);
  assert.equal(media.paused, true);
  manager.stop();
});
