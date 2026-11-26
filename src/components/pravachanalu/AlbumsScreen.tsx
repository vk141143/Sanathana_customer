import { MusicTextWizard } from '../audio/musicUi';
import { ContentSkeleton } from '../ContentSkeleton';
import React from 'react';
import type { PravachanaCategory, PravachanaSpeaker } from '../../services/pravachanaluService';

interface Props {
  speaker: PravachanaSpeaker;
  albums: PravachanaCategory[];
  loading: boolean;
  error: string;
  onSelect: (album: PravachanaCategory) => void;
  onBack: () => void;
  onRetry: () => void;
}

const BackArrow = () => (
  <svg width="18" height="18" viewBox="0 0 20 20" fill="none">
    <path d="M13 4L7 10l6 6" stroke="#C9973A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const AlbumsScreen: React.FC<Props> = ({ speaker, albums, loading, error, onSelect, onBack, onRetry }) => (
  <>
    {/* Centered speaker profile */}
    <div className="pv-speaker-profile">
      <div className="pv-speaker-profile-back">
        <button className="pv-back-btn" onClick={onBack} aria-label="Back" type="button"><BackArrow /></button>
      </div>
      {speaker.profile_image_url
        ? <img src={speaker.profile_image_url} alt={speaker.name} className="pv-speaker-profile-avatar" />
        : <div className="pv-speaker-profile-avatar-ph">ॐ</div>}
      <h2 className="pv-speaker-profile-name"><MusicTextWizard text={speaker.name} /></h2>
      {speaker.biography && <p className="pv-speaker-profile-bio"><MusicTextWizard text={speaker.biography} /></p>}
      <div className="pv-ornament">
        <span className="pv-ornament-line" />
        <span className="pv-ornament-diamond" />
        <span className="pv-ornament-line" />
      </div>
    </div>

    <div className="pv-divider" />

    {loading && (
      <ContentSkeleton />
    )}
    {!loading && error && (
      <div className="pv-error-notice">
        <span>{error}</span>
        <button onClick={onRetry}>Retry</button>
      </div>
    )}
    {!loading && !error && albums.length === 0 && (
      <div className="pv-empty">
        <div className="pv-empty-icon">ॐ</div>
        <p>No collections published yet.</p>
      </div>
    )}
    {!loading && !error && albums.length > 0 && (
      <div className="pv-section">
        <p className="pv-section-sub"><MusicTextWizard text="Collections" /></p>
        <h2 className="pv-section-title"><MusicTextWizard text="Albums" /></h2>
        <div className="pv-albums-grid">
          {albums.map(album => (
            <button key={album.id} className="pv-album-card" onClick={() => onSelect(album)} type="button">
              <div className="pv-album-cover">
                {album.thumbnail_url
                  ? <img src={album.thumbnail_url} alt={album.name} loading="lazy" />
                  : <div className="pv-album-cover-placeholder">ॐ</div>}
                <div className="pv-album-cover-overlay" />
                <div className="pv-album-play-btn">
                  <svg width="10" height="12" viewBox="0 0 10 12" fill="#1a0e04"><path d="M0 0l10 6-10 6V0z" /></svg>
                </div>
              </div>
              <div className="pv-album-info">
                <div className="pv-album-title"><MusicTextWizard text={album.name} /></div>
                {album.description && <div className="pv-album-meta"><MusicTextWizard text={album.description} /></div>}
              </div>
            </button>
          ))}
        </div>
      </div>
    )}
  </>
);
