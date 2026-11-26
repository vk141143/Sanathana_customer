import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Expand, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import type { SharedAudioState } from './audioManager';
import { AlbumArtwork } from './musicUi';

interface Props {
  playerState: SharedAudioState;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onCollapse: () => void;
  onExpand: () => void;
  onStop: () => void;
}

export const CompactMiniPlayer: React.FC<Props> = ({
  playerState, onTogglePlay, onNext, onPrev, onCollapse, onExpand, onStop,
}) => {
  const reducedMotion = useReducedMotion();
  const { album, track, isPlaying, currentSec, durationSec, loading } = playerState;
  if (!album || !track) return null;
  const progress = durationSec > 0 ? Math.min(1, Math.max(0, currentSec / durationSec)) : 0;

  return <motion.aside className="music-compact-player music-theme" layoutId="global-audio-shell"
    initial={false} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
    transition={{ duration: reducedMotion ? 0 : .2, ease: [.22, 1, .36, 1] }}
    aria-label="Compact audio player" data-loading={loading}>
    <div className="music-compact-main">
      <motion.button type="button" className="music-compact-art" layoutId="global-audio-artwork"
        onClick={onCollapse} aria-label="Collapse to floating player"
        transition={{ duration: reducedMotion ? 0 : .32, ease: [.22, 1, .36, 1] }}>
        <AlbumArtwork album={{ ...album, cover_url: track.cover_url || album.cover_url }} />
        <svg className="music-compact-progress" viewBox="0 0 52 52" role="progressbar"
          aria-label="Track progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <circle cx="26" cy="26" r="24" className="music-compact-progress-track" />
          <circle cx="26" cy="26" r="24" pathLength="100" strokeDasharray="100"
            strokeDashoffset={100 - progress * 100} className="music-compact-progress-elapsed" />
        </svg>
      </motion.button>
      <div className="music-compact-track">
        <strong>{track.title}</strong>
        <span><img src="/lotus.png" alt="" aria-hidden="true" />{album.title}</span>
      </div>
      <div className="music-compact-transport">
        <button type="button" onClick={onPrev} aria-label="Previous track"><SkipBack size={17} fill="currentColor" /></button>
        <button type="button" className="music-compact-play" onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause' : loading ? 'Cancel loading and pause' : 'Play'}>
          {isPlaying || loading ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
        </button>
        <button type="button" onClick={onNext} aria-label="Next track"><SkipForward size={17} fill="currentColor" /></button>
      </div>
      <div className="music-compact-actions">
        <button type="button" onClick={onExpand} aria-label="Expand full player"><Expand size={16} /></button>
        <button type="button" onClick={onStop} aria-label="Stop and close player"><X size={17} /></button>
      </div>
    </div>
    {playerState.error && <p className="music-compact-error" role="alert">{playerState.error}</p>}
  </motion.aside>;
};
