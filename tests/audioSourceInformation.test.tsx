import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { SourceInformationModal } from '../src/components/audio/SourceInformationModal';
import { NowPlayingScreen } from '../src/components/audio/NowPlayingScreen';
import type { PlayerState } from '../src/components/audio/useAudioPlayer';
import {
  fetchTrackSourceInformation,
  getYouTubeEmbedUrl,
  getYouTubeVideoId,
  hasTrackSourceInformation,
  normalizeTrackSourceInformation,
  TrackSourceInformation,
} from '../src/components/audio/sourceInformation';

type SourceResult = { data: Partial<TrackSourceInformation> | null; error: Error | null };
type SourceLookup = (trackId: string) => Promise<SourceResult>;

function installSourceLookup(lookup: SourceLookup) {
  let selectedColumns = '';
  let selectedTrackId = '';
  let calls = 0;
  const client = {
    from: (table: string) => {
      assert.equal(table, 'audio_tracks');
      return {
        select: (columns: string) => {
          selectedColumns = columns;
          return {
            eq: (column: string, value: string) => {
              assert.equal(column, 'id');
              selectedTrackId = value;
              return {
                maybeSingle: () => {
                  calls++;
                  return lookup(value);
                },
              };
            },
          };
        },
      };
    },
  };
  return {
    get columns() { return selectedColumns; },
    get trackId() { return selectedTrackId; },
    get calls() { return calls; },
    client: client as NonNullable<Parameters<typeof fetchTrackSourceInformation>[2]>,
    restore() {},
  };
}

function installDom() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return dom;
}

test('YouTube validation accepts normalized URLs and rejects unsupported hosts or IDs', () => {
  assert.equal(getYouTubeVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(getYouTubeVideoId('https://youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(getYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(getYouTubeVideoId('https://youtube.com.evil.example/embed/dQw4w9WgXcQ'), null);
  assert.equal(getYouTubeVideoId('javascript://youtube.com/embed/dQw4w9WgXcQ'), null);
  assert.equal(getYouTubeVideoId('https://youtube.com/embed/short'), null);
  assert.equal(getYouTubeEmbedUrl('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1&autoplay=0&controls=1&rel=0');
  assert.equal(getYouTubeEmbedUrl('https://example.com/video'), null);
});

test('missing metadata normalizes to empty values and is not considered available', () => {
  const information = normalizeTrackSourceInformation(null);
  assert.deepEqual(information, {
    source_youtube_url: null,
    source_channel_name: null,
    source_description: null,
  });
  assert.equal(hasTrackSourceInformation(information), false);
  assert.equal(hasTrackSourceInformation(normalizeTrackSourceInformation({ source_channel_name: '  Harived  ' })), true);
});

test('source information selects only the requested track and caches its result', async () => {
  const mock = installSourceLookup(async trackId => ({
    data: { source_channel_name: `Channel for ${trackId}`, source_description: null, source_youtube_url: null },
    error: null,
  }));
  try {
    const first = await fetchTrackSourceInformation('source-track-202', new AbortController().signal, mock.client);
    const repeated = await fetchTrackSourceInformation('source-track-202', undefined, mock.client);
    assert.equal(first.source_channel_name, 'Channel for source-track-202');
    assert.deepEqual(repeated, first);
    assert.equal(mock.trackId, 'source-track-202');
    assert.equal(mock.columns, 'source_youtube_url,source_channel_name,source_description');
    assert.equal(mock.calls, 1);
  } finally {
    mock.restore();
  }
});

test('Info control appears only for tracks marked with source information and opens that track', async () => {
  const dom = installDom();
  const root = createRoot(document.getElementById('root')!);
  let openedTrackId = '';
  const playerState: PlayerState = {
    album: {
      id: 'album-source-test',
      title: 'Sacred Collection',
      artist: 'Harived',
      description: 'Devotional songs',
      cover_url: '',
      status: 'Public',
      track_count: 1,
      tracks: [],
    },
    track: {
      id: 'selected-source-track',
      title: 'Morning Prayer',
      artist: 'Harived',
      album_id: 'album-source-test',
      language: 'Sanskrit',
      duration: '5:00',
      is_premium: false,
      audio_url: 'https://example.com/audio.mp3',
      status: 'Active',
      has_source_info: true,
    },
    trackIndex: 0,
    isPlaying: false,
    currentSec: 0,
    durationSec: 300,
    isShuffle: false,
    isRepeat: false,
  };
  const renderPlayer = (state: PlayerState) => <NowPlayingScreen
    playerState={state}
    isFavourite={false}
    onToggleFavourite={() => {}}
    onOpenSourceInfo={trackId => { openedTrackId = trackId; }}
    onTogglePlay={() => {}}
    onNext={() => {}}
    onPrev={() => {}}
    onSeek={() => {}}
    onToggleShuffle={() => {}}
    onToggleRepeat={() => {}}
    onMinimise={() => {}}
    animateEntrance={false}
    animateTrack={false}
    categoryContext={false}
  />;
  try {
    await act(async () => root.render(renderPlayer(playerState)));
    const infoButton = document.querySelector<HTMLButtonElement>('[aria-label="Source information for Morning Prayer"]');
    assert.ok(infoButton);
    await act(async () => infoButton.click());
    assert.equal(openedTrackId, 'selected-source-track');

    await act(async () => root.render(renderPlayer({
      ...playerState,
      track: { ...playerState.track!, has_source_info: false },
    })));
    assert.equal(document.querySelector('[aria-label="Source information for Morning Prayer"]'), null);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});

test('source modal shows loading and errors, retries, and closes on button or Android-style Escape', async () => {
  let releaseFirstRequest!: (result: SourceResult) => void;
  let requests = 0;
  const mock = installSourceLookup(() => {
    requests++;
    if (requests === 1) return new Promise(resolve => { releaseFirstRequest = resolve; });
    return Promise.resolve({ data: null, error: new Error('Source lookup failed') });
  });
  const dom = installDom();
  const root = createRoot(document.getElementById('root')!);
  const loadInformation = (trackId: string, signal?: AbortSignal) => fetchTrackSourceInformation(trackId, signal, mock.client);
  let closeCount = 0;
  try {
    await act(async () => {
      root.render(<SourceInformationModal trackId="source-error-track" trackTitle="Morning Prayer" onClose={() => { closeCount++; }} loadInformation={loadInformation} />);
    });
    assert.match(document.body.textContent ?? '', /Loading source information/);
    await act(async () => {
      releaseFirstRequest({ data: null, error: new Error('Source lookup failed') });
      await Promise.resolve();
    });
    assert.match(document.querySelector('[role="alert"]')?.textContent ?? '', /Source lookup failed/);
    await act(async () => document.querySelector<HTMLButtonElement>('.source-info-error button')!.click());
    await act(async () => { await Promise.resolve(); });
    assert.equal(mock.calls, 2);

    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Close source information"]')!.click());
    assert.equal(closeCount, 1);
    await act(async () => document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape' })));
    assert.equal(closeCount, 2);
  } finally {
    await act(async () => root.unmount());
    mock.restore();
    dom.window.close();
  }
});

test('switching tracks while source lookup is pending never displays the previous track data', async () => {
  const resolvers = new Map<string, (result: SourceResult) => void>();
  const mock = installSourceLookup(trackId => new Promise(resolve => resolvers.set(trackId, resolve)));
  const dom = installDom();
  const root = createRoot(document.getElementById('root')!);
  const loadInformation = (trackId: string, signal?: AbortSignal) => fetchTrackSourceInformation(trackId, signal, mock.client);
  const renderModal = (trackId: string) => <SourceInformationModal trackId={trackId} trackTitle={trackId} onClose={() => {}} loadInformation={loadInformation} />;
  try {
    await act(async () => root.render(renderModal('pending-track-a')));
    assert.match(document.body.textContent ?? '', /Loading source information/);
    await act(async () => root.render(renderModal('pending-track-b')));

    await act(async () => {
      resolvers.get('pending-track-a')!({ data: { source_description: 'Old track description' }, error: null });
      await Promise.resolve();
    });
    assert.doesNotMatch(document.body.textContent ?? '', /Old track description/);

    await act(async () => {
      resolvers.get('pending-track-b')!({ data: { source_description: 'Selected track description' }, error: null });
      await Promise.resolve();
    });
    assert.match(document.body.textContent ?? '', /Selected track description/);
    assert.doesNotMatch(document.body.textContent ?? '', /Old track description/);
    assert.equal(mock.trackId, 'pending-track-b');
  } finally {
    await act(async () => root.unmount());
    mock.restore();
    dom.window.close();
  }
});
