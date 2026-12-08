import React, { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { MusicTextWizard } from '../audio/musicUi';
import type { PravachanaPlayerState } from '../audio/usePravachanaPlayer';
import { fmtSec } from '../audio/usePravachanaPlayer';

const GL = '#E8C97A';
const G  = '#C9973A';

interface Props {
  state: PravachanaPlayerState;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onToggleRepeat: () => void;
  onSetSpeed: (s: number) => void;
  onMinimise: () => void;
  speeds: number[];
  animateTrack?: boolean;
  error?: string | null;
}

export const PravachanaPlayerScreen: React.FC<Props> = ({
  state, onTogglePlay, onNext, onPrev, onSeek,
  onToggleShuffle, onToggleRepeat, onSetSpeed, onMinimise, speeds, animateTrack = true, error,
}) => {
  const { track, album, speaker, isPlaying, currentSec, durationSec, isShuffle, isRepeat, speed, queue, trackIndex } = state;
  const reducedMotion = useReducedMotion();
  const dialog = useRef<HTMLDivElement>(null);
  const animation = useRef({ id: track?.id, enabled: animateTrack });
  if (animation.current.id !== track?.id) animation.current = { id: track?.id, enabled: animateTrack };
  useEffect(() => { const previous = document.activeElement as HTMLElement; dialog.current?.focus(); return () => previous?.focus(); }, []);
  if (!track) return null;

  const progress = durationSec > 0 ? Math.min(1, currentSec / durationSec) : 0;
  const coverUrl = track.thumbnail_url ?? album?.thumbnail_url ?? null;

  const handleSeekClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!durationSec) return;
    const rect = e.currentTarget.getBoundingClientRect();
    onSeek(Math.round(((e.clientX - rect.left) / rect.width) * durationSec));
  };
  const handleSeekPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 || !durationSec) return;
    const rect = e.currentTarget.getBoundingClientRect();
    onSeek(Math.round(((e.clientX - rect.left) / rect.width) * durationSec));
  };

  return (
    <motion.div className="pv-player-screen" role="dialog" aria-label="Now Playing" ref={dialog} tabIndex={-1} onKeyDown={e => { if (e.key === 'Escape') onMinimise(); }} initial={false} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reducedMotion ? 0 : .25 }}>
      {coverUrl && <img src={coverUrl} alt="" className="pv-player-bg-art" />}
      <div className="pv-player-bg-grad" />

      {/* Mandala watermark */}
      <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', pointerEvents:'none', opacity:0.055, zIndex:1 }}>
        <svg width="340" height="340" viewBox="0 0 340 340">
          <circle cx="170" cy="170" r="165" fill="none" stroke={GL} strokeWidth="0.5" strokeDasharray="3 10" />
          <circle cx="170" cy="170" r="135" fill="none" stroke={GL} strokeWidth="0.3" strokeDasharray="2 8" />
          <circle cx="170" cy="170" r="105" fill="none" stroke={GL} strokeWidth="0.4" strokeDasharray="4 7" />
          <circle cx="170" cy="170" r="75"  fill="none" stroke={GL} strokeWidth="0.3" strokeDasharray="2 6" />
          {[0,30,60,90,120,150,180,210,240,270,300,330].map(d => (
            <line key={d} x1="170" y1="5" x2="170" y2="38" stroke={GL} strokeWidth="0.7"
              transform={`rotate(${d} 170 170)`} />
          ))}
          {[0,45,90,135,180,225,270,315].map(d => (
            <path key={d} d="M170 38 L166 54 L170 50 L174 54 Z" fill={GL} opacity="0.5"
              transform={`rotate(${d} 170 170)`} />
          ))}
        </svg>
      </div>

      <div className="pv-player-content">
        {/* Top bar */}
        <div className="pv-player-topbar">
          <button className="pv-back-btn" onClick={onMinimise} aria-label="Minimise" type="button">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <path d="M4 7l5 5 5-5" stroke={GL} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <div className="pv-player-topbar-center">
            <div className="pv-player-topbar-label">Now Playing</div>
            <div className="pv-player-topbar-album"><span key={track.id}><MusicTextWizard text={album?.name ?? ''} animate={animation.current.enabled} /></span></div>
          </div>
          <div style={{ width: 38 }} />
        </div>

        {/* Artwork */}
        <motion.div layoutId="global-audio-artwork" className="pv-player-artwork-wrap" transition={{ duration: reducedMotion ? 0 : .42, ease: [.22, 1, .36, 1] }}>
          {coverUrl
            ? <img src={coverUrl} alt={track.title} className="pv-player-artwork" />
            : <div className="pv-player-artwork-placeholder">ॐ</div>}
        </motion.div>

        {/* Track info */}
        <div className="pv-player-track-info">
          <div className="pv-player-track-title"><span key={track.id}><MusicTextWizard text={track.title} animate={animation.current.enabled} /></span></div>
          <div className="pv-player-track-speaker"><span key={track.id}><MusicTextWizard text={speaker?.name ?? ''} animate={animation.current.enabled} /></span></div>
          {queue.length > 0 && (
            <div className="pv-player-track-count">Track {trackIndex + 1} of {queue.length}</div>
          )}
        </div>

        {error && <p role="alert" className="music-playback-error">{error}</p>}
        {/* Seek */}
        <div className="pv-player-seek-wrap">
          <input aria-label="Playback position" type="range" min="0" max={durationSec || 0} value={Math.min(currentSec, durationSec || 0)} step="1" disabled={!durationSec} onChange={e => onSeek(Number(e.target.value))} style={{ width: '100%', accentColor: G }} />
          <div className="pv-player-seek-times">
            <span>{fmtSec(currentSec)}</span>
            <span>{fmtSec(durationSec)}</span>
          </div>
        </div>

        {/* Controls */}
        <div className="pv-player-controls">
          <button className="pv-ctrl-icon" onClick={onToggleShuffle} aria-label="Shuffle" aria-pressed={isShuffle} type="button" style={{ opacity: isShuffle ? 1 : 0.32 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={GL} strokeWidth="1.8" strokeLinecap="round">
              <polyline points="16 3 21 3 21 8" /><line x1="4" y1="20" x2="21" y2="3" />
              <polyline points="21 16 21 21 16 21" /><line x1="15" y1="15" x2="21" y2="21" />
            </svg>
          </button>
          <button className="pv-ctrl-skip" onClick={onPrev} aria-label="Previous track" type="button">
            <svg width="30" height="30" viewBox="0 0 24 24" fill={GL}><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" /></svg>
          </button>
          <button className="pv-ctrl-play" onClick={onTogglePlay} aria-label={isPlaying ? 'Pause' : 'Play'} type="button"
            style={{ boxShadow: isPlaying ? `0 0 0 8px rgba(201,151,58,0.14), 0 0 36px rgba(201,151,58,0.35)` : `0 0 0 8px rgba(201,151,58,0.07)` }}>
            {isPlaying
              ? <svg width="24" height="24" viewBox="0 0 24 24" fill="#1a0e04"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>
              : <svg width="24" height="24" viewBox="0 0 24 24" fill="#1a0e04" style={{ marginLeft:3 }}><path d="M5 3l14 9-14 9V3z" /></svg>}
          </button>
          <button className="pv-ctrl-skip" onClick={onNext} aria-label="Next track" type="button">
            <svg width="30" height="30" viewBox="0 0 24 24" fill={GL}><path d="M6 18l8.5-6L6 6v12zm2.5-6l5.5-4v8l-5.5-4zM16 6h2v12h-2z" /></svg>
          </button>
          <button className="pv-ctrl-icon" onClick={onToggleRepeat} aria-label="Repeat track" aria-pressed={isRepeat} type="button" style={{ opacity: isRepeat ? 1 : 0.32 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={GL} strokeWidth="1.8" strokeLinecap="round">
              <polyline points="17 1 21 5 17 9" /><path d="M3 11V9a4 4 0 014-4h14" />
              <polyline points="7 23 3 19 7 15" /><path d="M21 13v2a4 4 0 01-4 4H3" />
            </svg>
          </button>
        </div>

        {/* Speed */}
        <div className="pv-player-speed-row">
          {speeds.map(s => (
            <button key={s} className={`pv-speed-btn${speed === s ? ' active' : ''}`}
              onClick={() => onSetSpeed(s)} type="button">{s}×</button>
          ))}
        </div>

        <div style={{ marginTop:'auto', textAlign:'center', paddingTop:14 }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:8 }}>
            <span style={{ display:'block', width:24, height:1, background:`linear-gradient(90deg,transparent,rgba(201,151,58,0.35))` }} />
            <p style={{ fontSize: 'var(--font-meta)', letterSpacing:'0.26em', color:`rgba(201,151,58,0.3)`, textTransform:'uppercase' }}>Listen · Reflect · Devote</p>
            <span style={{ display:'block', width:24, height:1, background:`linear-gradient(90deg,rgba(201,151,58,0.35),transparent)` }} />
          </div>
        </div>
      </div>
    </motion.div>
  );
};
