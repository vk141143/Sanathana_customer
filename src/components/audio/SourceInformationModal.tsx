import React, { useEffect, useState } from 'react';
import { AlertCircle, ExternalLink, Info, LoaderCircle, X } from 'lucide-react';
import { useAndroidBackHandler } from '../../lib/androidBack';
import {
  fetchTrackSourceInformation,
  getYouTubeEmbedUrl,
  getYouTubeVideoId,
  hasTrackSourceInformation,
  openOriginalYouTubeVideo,
  TrackSourceInformation,
} from './sourceInformation';

interface Props {
  trackId: string;
  trackTitle: string;
  onClose: () => void;
  loadInformation?: typeof fetchTrackSourceInformation;
}

export function SourceInformationModal({ trackId, trackTitle, onClose, loadInformation = fetchTrackSourceInformation }: Props) {
  const [information, setInformation] = useState<TrackSourceInformation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [embedFailed, setEmbedFailed] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useAndroidBackHandler(() => {
    onClose();
    return true;
  }, true, 900);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setInformation(null);
    setEmbedFailed(false);
    setBrowserError(null);
    void loadInformation(trackId, controller.signal).then(result => {
      if (!controller.signal.aborted) setInformation(result);
    }).catch(failure => {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : 'Unable to load source information.');
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [attempt, loadInformation, trackId]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  const videoId = getYouTubeVideoId(information?.source_youtube_url);
  const embedUrl = getYouTubeEmbedUrl(information?.source_youtube_url);
  const showEmpty = information && !hasTrackSourceInformation(information);
  const openOriginal = async () => {
    if (!videoId) return;
    setBrowserError(null);
    try {
      await openOriginalYouTubeVideo(videoId);
    } catch (failure) {
      setBrowserError(failure instanceof Error ? failure.message : 'Unable to open the original video.');
    }
  };

  return <div className="source-info-backdrop" onMouseDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section className="source-info-sheet" role="dialog" aria-modal="true" aria-labelledby="source-info-title">
      <header className="source-info-header">
        <div className="source-info-heading">
          <span className="source-info-icon"><Info size={18} /></span>
          <div><p className="music-eyebrow">TRACK DETAILS</p><h2 id="source-info-title">Source Information</h2></div>
        </div>
        <button className="source-info-close" type="button" onClick={onClose} aria-label="Close source information"><X size={20} /></button>
      </header>
      <p className="source-info-track">{trackTitle}</p>
      <div className="source-info-content" aria-live="polite">
        {loading ? <p className="source-info-state"><LoaderCircle className="source-info-spinner" size={20} />Loading source information…</p>
          : error ? <div className="source-info-state source-info-error" role="alert"><AlertCircle size={20} /><span>{error}<button type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button></span></div>
          : showEmpty ? <p className="source-info-state">Source information is not available for this audio yet.</p>
          : information && <>
            {information.source_channel_name && <section className="source-info-section"><h3>Source Channel</h3><p>{information.source_channel_name}</p></section>}
            {information.source_description && <section className="source-info-section"><h3>About this Audio</h3><p>{information.source_description}</p></section>}
            {videoId && <section className="source-info-section source-info-video"><h3>Original Video</h3>
              {!embedFailed && embedUrl && <div className="source-info-video-frame"><iframe
                title={`Original video for ${trackTitle}`}
                src={embedUrl}
                referrerPolicy="strict-origin-when-cross-origin"
                allow="encrypted-media; picture-in-picture; web-share"
                allowFullScreen
                onError={() => setEmbedFailed(true)}
              /></div>}
              {embedFailed && <p className="source-info-video-fallback">The embedded video is unavailable. You can open the original video instead.</p>}
              <button className="source-info-open" type="button" onClick={() => void openOriginal()}><ExternalLink size={16} />Open original video</button>
              {browserError && <p className="source-info-browser-error" role="alert">{browserError}</p>}
            </section>}
          </>}
      </div>
    </section>
  </div>;
}
