import React from 'react';
import type { PravachanaPlayerState } from '../audio/usePravachanaPlayer';
import { fmtSec } from '../audio/usePravachanaPlayer';

interface Props {
  state: PravachanaPlayerState;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onExpand: () => void;
}

export const PravachanaMiniPlayer: React.FC<Props> = ({ state, onTogglePlay, onNext, onPrev, onExpand }) => {
  const { track, album, isPlaying, currentSec, durationSec } = state;
  if (!track) return null;

  const progress = durationSec > 0 ? (currentSec / durationSec) * 100 : 0;
  const coverUrl = track.thumbnail_url ?? album?.thumbnail_url ?? null;

  return (
    <div className="pv-mini-player">
      <div className="pv-mini-inner" onClick={onExpand}>
        <div className="pv-mini-progress">
          <div className="pv-mini-progress-fill" style={{ width: `${progress}%` }} />
        </div>
        <div className="pv-mini-body">
          {coverUrl
            ? <img src={coverUrl} alt="" className="pv-mini-thumb" />
            : <div className="pv-mini-thumb" style={{ display:'flex',alignItems:'center',justifyContent:'center',fontSize:18,color:'#d4af37' }}>ॐ</div>}
          <div className="pv-mini-info">
            <div className="pv-mini-title">{track.title}</div>
            <div className="pv-mini-sub">{album?.name} · {fmtSec(currentSec)}</div>
          </div>
          <div className="pv-mini-controls" onClick={e => e.stopPropagation()}>
            <button className="pv-mini-ctrl" onClick={onPrev} type="button" aria-label="Previous">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="#c89b3c"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" /></svg>
            </button>
            <button className="pv-mini-play" onClick={onTogglePlay} type="button" aria-label={isPlaying ? 'Pause' : 'Play'}>
              {isPlaying
                ? <svg width="12" height="12" viewBox="0 0 24 24" fill="#1a0e04"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
                : <svg width="12" height="12" viewBox="0 0 24 24" fill="#1a0e04" style={{ marginLeft: 1 }}><path d="M5 3l14 9-14 9V3z" /></svg>}
            </button>
            <button className="pv-mini-ctrl" onClick={onNext} type="button" aria-label="Next">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="#c89b3c"><path d="M6 18l8.5-6L6 6v12zm2.5-6l5.5-4v8l-5.5-4zM16 6h2v12h-2z" /></svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
