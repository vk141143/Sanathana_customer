import { cache } from '../lib/cache';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import type { NavTab } from '../types';
import {
  getSpeakers,
  getAlbumsForSpeaker,
  getTracksForAlbum,
  type Discourse,
  type PravachanaCategory,
  type PravachanaSpeaker,
} from '../services/pravachanaluService';
import { usePravachanaPlayer } from './audio/usePravachanaPlayer';
import { SpeakersScreen } from './pravachanalu/SpeakersScreen';
import { AlbumsScreen } from './pravachanalu/AlbumsScreen';
import { TrackListScreen } from './pravachanalu/TrackListScreen';
import { audioManager } from './audio/audioManager';
import { MusicTextWizard } from './audio/musicUi';
import { useAndroidBackHandler } from '../lib/androidBack';
import './pravachanalu.css';

export interface PravachanaluViewProps {
  onBack?: () => void;
  onTabChange: (tab: NavTab) => void;
}

type Screen = 'speakers' | 'albums' | 'tracks' | 'player';

export function PravachanaluView({ onTabChange }: PravachanaluViewProps) {
  const [screen, setScreen] = useState<Screen>('speakers');

  const [speakers, setSpeakers] = useState<PravachanaSpeaker[]>(() => cache.get<PravachanaSpeaker[]>('pravachana_speakers') ?? []);
  const [speakersLoading, setSpeakersLoading] = useState(() => cache.get('pravachana_speakers') === null);
  const requests = useRef([0, 0, 0]);
  useEffect(() => () => { requests.current = requests.current.map(value => value + 1); }, []);
  const [speakersError, setSpeakersError] = useState('');

  const [selectedSpeaker, setSelectedSpeaker] = useState<PravachanaSpeaker | null>(null);
  const [albums, setAlbums] = useState<PravachanaCategory[]>([]);
  const [albumsLoading, setAlbumsLoading] = useState(false);
  const [albumsError, setAlbumsError] = useState('');

  const [selectedAlbum, setSelectedAlbum] = useState<PravachanaCategory | null>(null);
  const [tracks, setTracks] = useState<Discourse[]>([]);
  const [tracksLoading, setTracksLoading] = useState(false);
  const [tracksError, setTracksError] = useState('');

  const { state: playerState, playTrack, togglePlay, seek, next, prev, setSpeed, toggleShuffle, toggleRepeat, SPEEDS } = usePravachanaPlayer({
    includeProgress: false,
  });

  // ── Load speakers ──────────────────────────────────────────────────────────
  const loadSpeakers = useCallback(() => {
    const request = ++requests.current[0];
    setSpeakersLoading(cache.get('pravachana_speakers') === null);
    setSpeakersError('');
    getSpeakers()
      .then(data => { if (request !== requests.current[0]) return; setSpeakers(data); setSpeakersLoading(false); })
      .catch(e => { if (request !== requests.current[0]) return; setSpeakersError(e.message); setSpeakersLoading(false); });
  }, []);

  useEffect(() => { loadSpeakers(); }, [loadSpeakers]);

  // ── Load albums for speaker ────────────────────────────────────────────────
  const loadAlbums = useCallback((speaker: PravachanaSpeaker) => {
    const request = ++requests.current[1];
    setAlbumsLoading(cache.get(`pravachana_albums_${speaker.id}`) === null);
    setAlbumsError('');
    getAlbumsForSpeaker(speaker.id)
      .then(data => { if (request !== requests.current[1]) return; setAlbums(data); setAlbumsLoading(false); })
      .catch(e => { if (request !== requests.current[1]) return; setAlbumsError(e.message); setAlbumsLoading(false); });
  }, []);

  // ── Load tracks for album ──────────────────────────────────────────────────
  const loadTracks = useCallback((speaker: PravachanaSpeaker, album: PravachanaCategory) => {
    const request = ++requests.current[2];
    setTracksLoading(cache.get(`pravachana_tracks_${speaker.id}_${album.id}`) === null);
    setTracksError('');
    getTracksForAlbum(speaker.id, album.id)
      .then(data => { if (request !== requests.current[2]) return; setTracks(data); setTracksLoading(false); })
      .catch(e => { if (request !== requests.current[2]) return; setTracksError(e.message); setTracksLoading(false); });
  }, []);

  // ── Navigation handlers ────────────────────────────────────────────────────
  const handleSelectSpeaker = (speaker: PravachanaSpeaker) => {
    setSelectedSpeaker(speaker);
    setAlbums([]);
    loadAlbums(speaker);
    setScreen('albums');
    window.scrollTo(0, 0);
  };

  const handleSelectAlbum = (album: PravachanaCategory) => {
    setSelectedAlbum(album);
    setTracks([]);
    loadTracks(selectedSpeaker!, album);
    setScreen('tracks');
    window.scrollTo(0, 0);
  };

  const handlePlayTrack = (index: number) => {
    if (!selectedAlbum || !selectedSpeaker) return;
    playTrack(tracks, index, selectedAlbum, selectedSpeaker);
    audioManager.open();
  };

  const handlePlayAll = () => {
    if (tracks.length > 0) handlePlayTrack(0);
  };

  const handleBackToSpeakers = () => { setScreen('speakers'); window.scrollTo(0, 0); };
  const handleBackToAlbums = () => { setScreen('albums'); window.scrollTo(0, 0); };
  useAndroidBackHandler(() => {
    if (screen === 'tracks') handleBackToAlbums();
    else if (screen === 'albums') handleBackToSpeakers();
    else return false;
    return true;
  }, screen !== 'speakers', 700);

  return (
    <main className="pv-page">
      {/* Header */}
      <header className="pv-header">
        <button className="pv-brand" onClick={() => onTabChange('home')} type="button" aria-label="Harived home">
          <img src="/lotus.png" alt="" />
          <span>Harived</span>
        </button>
        {screen !== 'speakers' && (
          <button
            className="pv-back-btn"
            type="button"
            aria-label="Back"
            onClick={screen === 'albums' ? handleBackToSpeakers : handleBackToAlbums}
          >
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none">
              <path d="M13 4L7 10l6 6" stroke="#d4af37" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
      </header>

      {/* Hero — only on speakers screen */}
      {screen === 'speakers' && (
        <div className="pv-hero">
          <img src="/assets/sadhana/temple.webp" alt="" />
          <div className="pv-hero-overlay" />
          <div className="pv-hero-copy">
            <span className="eyebrow">Pravachanalu</span>
            <h1><MusicTextWizard text="Spiritual Discourses" /></h1>
            <p><MusicTextWizard text="Wisdom from sacred teachers to guide a meaningful life." delay={.1} /></p>
          </div>
        </div>
      )}

      {/* Screens */}
      {screen === 'speakers' && (
        <SpeakersScreen
          speakers={speakers}
          loading={speakersLoading}
          error={speakersError}
          onSelect={handleSelectSpeaker}
          onRetry={loadSpeakers}
        />
      )}

      {screen === 'albums' && selectedSpeaker && (
        <AlbumsScreen
          speaker={selectedSpeaker}
          albums={albums}
          loading={albumsLoading}
          error={albumsError}
          onSelect={handleSelectAlbum}
          onBack={handleBackToSpeakers}
          onRetry={() => loadAlbums(selectedSpeaker)}
        />
      )}

      {screen === 'tracks' && selectedAlbum && selectedSpeaker && (
        <TrackListScreen
          album={selectedAlbum}
          speaker={selectedSpeaker}
          tracks={tracks}
          loading={tracksLoading}
          error={tracksError}
          activeTrackId={playerState.track?.id ?? null}
          isPlaying={playerState.isPlaying}
          onPlayTrack={handlePlayTrack}
          onPlayAll={handlePlayAll}
          onBack={handleBackToAlbums}
          onRetry={() => loadTracks(selectedSpeaker, selectedAlbum)}
        />
      )}

    </main>
  );
}
