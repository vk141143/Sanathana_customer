import { MusicTextWizard } from '../audio/musicUi';
import { ContentSkeleton } from '../ContentSkeleton';
import React from 'react';
import type { PravachanaSpeaker } from '../../services/pravachanaluService';

interface Props {
  speakers: PravachanaSpeaker[];
  loading: boolean;
  error: string;
  onSelect: (speaker: PravachanaSpeaker) => void;
  onRetry: () => void;
}

export const SpeakersScreen: React.FC<Props> = ({ speakers, loading, error, onSelect, onRetry }) => {
  if (loading) {
    return (
      <ContentSkeleton />
    );
  }
  if (error) {
    return (
      <div className="pv-error-notice" style={{ margin: '24px 16px' }}>
        <span>{error}</span>
        <button onClick={onRetry}>Retry</button>
      </div>
    );
  }
  if (!speakers.length) {
    return (
      <div className="pv-empty">
        <div className="pv-empty-icon">ॐ</div>
        <p>No teachers available yet.</p>
      </div>
    );
  }
  return (
    <div className="pv-section">
      <p className="pv-section-sub"><MusicTextWizard text="Browse by Teacher" /></p>
      <h2 className="pv-section-title"><MusicTextWizard text="Spiritual Teachers" /></h2>
      <div className="pv-speakers-grid">
        {speakers.map(s => (
          <button key={s.id} className="pv-speaker-card" onClick={() => onSelect(s)} type="button">
            {s.profile_image_url
              ? <img src={s.profile_image_url} alt={s.name} className="pv-speaker-avatar" loading="lazy" />
              : <div className="pv-speaker-avatar-placeholder">ॐ</div>}
            <span className="pv-speaker-name"><MusicTextWizard text={s.name} /></span>
            {s.biography && <span className="pv-speaker-bio"><MusicTextWizard text={s.biography} /></span>}
            <span className="pv-speaker-card-line" aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
};
