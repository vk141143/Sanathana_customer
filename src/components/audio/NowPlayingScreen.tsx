import React, { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ChevronDown, Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Heart, Info } from 'lucide-react';
import { PlayerState, fmtSec } from './useAudioPlayer';
import { AlbumArtwork, MusicTextWizard, TempleOutline } from './musicUi';
interface Props {
  isFavourite: boolean; onToggleFavourite: () => void; saveError?: string | null;
  showFavourite?: boolean;
  onOpenSourceInfo: (trackId: string) => void;
  playerState: PlayerState; onTogglePlay: () => void; onNext: () => void; onPrev: () => void;
  onSeek: (sec: number) => void; onToggleShuffle: () => void; onToggleRepeat: () => void; onMinimise: () => void;
  animateEntrance: boolean; animateTrack: boolean; categoryContext: boolean;
}
export const NowPlayingScreen: React.FC<Props> = ({ isFavourite, onToggleFavourite, saveError, showFavourite = true, onOpenSourceInfo, playerState, onTogglePlay, onNext, onPrev, onSeek, onToggleShuffle, onToggleRepeat, onMinimise, animateEntrance, animateTrack, categoryContext }) => {
  const { album, track, isPlaying, currentSec, durationSec, isShuffle, isRepeat } = playerState;
  const dialog = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const animateOnEntry = useRef(animateEntrance).current;
  const trackAnimation = useRef({ id: track?.id, enabled: animateTrack });
  if (trackAnimation.current.id !== track?.id) trackAnimation.current = { id: track?.id, enabled: animateTrack };
  const animateCurrentTrack = trackAnimation.current.enabled;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => previous?.focus();
  }, []);
  if (!album || !track) return null;
  return <motion.div className={`music-player music-theme${categoryContext ? ' music-player-category-context' : ''}`} role="dialog" aria-modal="false" aria-label="Now Playing" ref={dialog} tabIndex={-1}
    initial={animateOnEntry && !reducedMotion ? { opacity: 0, y: 8 } : false} animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: 8, transition: { duration: .2, ease: [.22, 1, .36, 1] } }}
    transition={{ duration: .32, ease: [.22, 1, .36, 1] }} onKeyDown={e => {
    if (e.key === 'Escape') onMinimise();

  }}>
    <header className="music-topbar"><button className="music-icon" onClick={onMinimise} aria-label="Minimise player"><ChevronDown /></button><span className="music-player-heading">Now Playing</span><span className="music-icon-spacer" /></header>
    <div className="music-player-stage">
      <div className="music-artwork-halo" aria-hidden="true" />
      <motion.div key={track.id} layoutId="global-audio-artwork" className="music-player-art-frame"
        initial={animateCurrentTrack && !reducedMotion ? { opacity: 0, scale: .96 } : false} animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: .4, ease: [.22, 1, .36, 1] }}>
        <AlbumArtwork album={{ ...album, cover_url: track.cover_url || album.cover_url }} className="music-player-art" /><TempleOutline />
      </motion.div>
    </div>
    <motion.div key={track.id} className="music-player-title-row" initial={animateCurrentTrack && !reducedMotion ? { opacity: .7, y: 5 } : false}
      animate={{ opacity: 1, y: 0 }} transition={{ duration: .3, delay: .08, ease: [.22, 1, .36, 1] }}>
      <div className="music-playing-info"><p className="music-eyebrow"><MusicTextWizard text={album.title} animate={animateCurrentTrack} /></p>
        <h1><MusicTextWizard text={track.title} animate={animateCurrentTrack} /></h1>
        <p className="music-muted"><MusicTextWizard text={album.description || track.artist || album.artist || 'Devotional music'} animate={animateCurrentTrack} /></p>
      </div>
      <div className="music-player-track-actions">
        {track.has_source_info && <button className="music-icon music-source-info-trigger" type="button" aria-label={`Source information for ${track.title}`} onClick={() => onOpenSourceInfo(track.id)}><Info size={19} /></button>}
        {showFavourite && <button className="music-icon music-favourite" aria-label={isFavourite ? 'Remove from favourites on this device' : 'Save to favourites on this device'} aria-pressed={isFavourite} onClick={onToggleFavourite}><Heart size={23} fill={isFavourite ? 'currentColor' : 'none'} /></button>}
      </div>
    </motion.div>
    {saveError && <p className="music-playback-error" role="alert">{saveError}</p>}
    <motion.div className="music-timeline" data-playing={isPlaying} aria-hidden="true" initial={animateCurrentTrack && !reducedMotion ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: .35, delay: .16 }}>
      {Array.from({ length: 48 }, (_, i) => <i key={i} data-elapsed={durationSec > 0 && i / 48 <= currentSec / durationSec}
        style={{ height: `${8 + 22 * Math.abs(Math.sin(i * 0.43) * Math.cos(i * 0.19))}px`, animationDelay: `${(i % 9) * .07}s` }} />)}
    </motion.div>
    {playerState.error && <p className="music-playback-error" role="alert">{playerState.error}</p>}
    <div className="music-seek"><label className="sr-only" htmlFor="music-seek">Playback position</label><input id="music-seek" type="range" min="0" max={durationSec || 0} value={Math.min(currentSec, durationSec || 0)} disabled={!durationSec} step="1" onChange={e => onSeek(Number(e.target.value))} aria-valuetext={`${fmtSec(currentSec)} of ${fmtSec(durationSec)}`} /><div><span>{fmtSec(currentSec)}</span><span>{fmtSec(durationSec)}</span></div></div>
    <div className="music-playback-controls"><button className="music-icon" aria-label="Shuffle" aria-pressed={isShuffle} onClick={onToggleShuffle}><Shuffle size={20} /></button><button className="music-icon" aria-label="Previous track" onClick={onPrev}><SkipBack size={27} fill="currentColor" /></button><button className="music-main-play" aria-label={isPlaying ? 'Pause' : 'Play'} onClick={onTogglePlay}>{isPlaying ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}</button><button className="music-icon" aria-label="Next track" onClick={onNext}><SkipForward size={27} fill="currentColor" /></button><button className="music-icon" aria-label="Repeat track" aria-pressed={isRepeat} onClick={onToggleRepeat}><Repeat size={20} /></button></div>
    <div className="music-player-lamplight" aria-hidden="true" />
    <p className="music-player-footer">Track {playerState.trackIndex + 1} of {album.tracks?.length ?? 0}<span>LISTEN · REFLECT · DEVOTE</span></p>
  </motion.div>;
};
