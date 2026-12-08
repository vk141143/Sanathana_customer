import { MusicTextWizard } from '../audio/musicUi';
import { ContentSkeleton } from '../ContentSkeleton';
import React from 'react';
import type { Discourse, PravachanaCategory, PravachanaSpeaker } from '../../services/pravachanaluService';
import { fmtSec } from '../audio/usePravachanaPlayer';

interface Props {
  album: PravachanaCategory;
  speaker: PravachanaSpeaker;
  tracks: Discourse[];
  loading: boolean;
  error: string;
  activeTrackId: string | null;
  isPlaying: boolean;
  onPlayTrack: (index: number) => void;
  onPlayAll: () => void;
  onBack: () => void;
  onRetry: () => void;
}

const BackArrow = () => (
  <svg width="18" height="18" viewBox="0 0 20 20" fill="none">
    <path d="M13 4L7 10l6 6" stroke="#C9973A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const PlayingBars = () => (
  <span className="pv-bars" aria-label="Playing">
    <span /><span /><span />
  </span>
);

export const TrackListScreen: React.FC<Props> = ({
  album, speaker, tracks, loading, error,
  activeTrackId, isPlaying, onPlayTrack, onPlayAll, onBack, onRetry,
}) => (
  <>
    <div className="pv-album-header">
      {album.thumbnail_url
        ? <img src={album.thumbnail_url} alt={album.name} />
        : <div style={{ width:'100%',height:'100%',background:'radial-gradient(circle at 40% 35%,#2a1a08,#0d0804)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:56,color:'#C9973A',opacity:0.6 }}>ॐ</div>}
      <div className="pv-album-header-overlay" />
      <button className="pv-back-btn" onClick={onBack} type="button" aria-label="Back"
        style={{ position:'absolute', top:14, left:14 }}>
        <BackArrow />
      </button>
      <div className="pv-album-header-copy">
        <h2><MusicTextWizard text={album.name} /></h2>
        <p><MusicTextWizard text={`${speaker.name}${album.description ? ` · ${album.description}` : ''}`} delay={.1} /></p>
      </div>
    </div>

    {tracks.length > 0 && (
      <button className="pv-play-all-btn" onClick={onPlayAll} type="button">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M5 3l14 9-14 9V3z" /></svg>
        Play All
        <span style={{ opacity: 0.55, fontSize: 'var(--font-meta)' }}>· {tracks.length} tracks</span>
      </button>
    )}

    {loading && <ContentSkeleton kind="tracks" />}
    {!loading && error && <div className="pv-error-notice"><span>{error}</span><button onClick={onRetry}>Retry</button></div>}
    {!loading && !error && tracks.length === 0 && <div className="pv-empty"><p>No tracks published yet.</p></div>}
    {!loading && !error && tracks.length > 0 && (
      <div className="pv-track-list">
        {tracks.map((track, i) => {
          const active = track.id === activeTrackId;
          return (
            <button
              key={track.id}
              className={`pv-track-row${active ? ' active' : ''}`}
              onClick={() => onPlayTrack(i)}
              type="button"
            >
              <span className="pv-track-num">
                {active && isPlaying ? <PlayingBars /> : (track.episode_number ?? i + 1)}
              </span>
              {track.thumbnail_url
                ? <img src={track.thumbnail_url} alt="" className="pv-track-thumb" loading="lazy" />
                : <div className="pv-track-thumb-placeholder">ॐ</div>}
              <div className="pv-track-info">
                <div className="pv-track-title"><MusicTextWizard text={track.title} /></div>
                <div className="pv-track-meta">
                  {track.language}{track.episode_number ? ` · Ep ${track.episode_number}` : ''}
                </div>
              </div>
              <span className="pv-track-dur">{fmtSec(track.duration_seconds)}</span>
            </button>
          );
        })}
      </div>
    )}
  </>
);
