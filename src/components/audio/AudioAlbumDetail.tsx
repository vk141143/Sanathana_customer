import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, Play, Shuffle, AudioLines } from 'lucide-react';
import { SupabaseAlbum } from './useSupabaseAudio';
import { PlayerState, fmtSec } from './useAudioPlayer';
import { AlbumArtwork, MusicTextWizard } from './musicUi';
interface Props {
  album: SupabaseAlbum; playerState: PlayerState; onPlayTrack: (index: number) => void;
  onBack: () => void; onOpenPlayer: () => void; onShuffle: () => void; animateEntrance: boolean;
}
export const AudioAlbumDetail: React.FC<Props> = ({ album, playerState, onPlayTrack, onBack, onOpenPlayer, onShuffle, animateEntrance }) => {
  const reducedMotion = useReducedMotion();
  const animateOnEntry = React.useRef(animateEntrance).current;
  const tracks = album.tracks ?? [];
  const durations = tracks.map(t => /^\d+(:\d{1,2}){1,2}$/.test(t.duration ?? '') ? t.duration.split(':').reduce((n, v) => n * 60 + Number(v), 0) : 0);
  const total = durations.every(Boolean) ? durations.reduce((a, b) => a + b, 0) : 0;
  const handlePlay = (i: number) => { onPlayTrack(i); onOpenPlayer(); };
  return <motion.section className="music-page music-detail" aria-label={album.title}
    initial={animateOnEntry && !reducedMotion ? { opacity: 0, y: 7 } : false} animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: 5, transition: { duration: .2, ease: [.22, 1, .36, 1] } }}
    transition={{ duration: .32, ease: [.22, 1, .36, 1] }}>
    <header className="music-topbar"><button className="music-icon" onClick={onBack} aria-label="Back to Music Albums"><ArrowLeft /></button><span className="music-eyebrow">SACRED COLLECTION</span><span className="music-icon-spacer" /></header>
    <motion.div className="music-detail-stage" initial={animateOnEntry && !reducedMotion ? { opacity: 0, scale: .97 } : false}
      animate={{ opacity: 1, scale: 1 }} transition={{ duration: .42, delay: .04, ease: [.22, 1, .36, 1] }}>
      <AlbumArtwork album={album} className="music-detail-art" />
    </motion.div>
    <div className="music-album-info"><p className="music-eyebrow">{album.artist || 'A SACRED COLLECTION'}</p><h1><MusicTextWizard text={album.title} animate={animateOnEntry} /></h1><p className="music-muted">{tracks.length} tracks{total > 0 ? ` · ${fmtSec(total)}` : ''}{album.artist ? ` · ${album.artist}` : ''}</p>{album.description && <p className="music-description"><MusicTextWizard text={album.description} animate={animateOnEntry} delay={.1} /></p>}</div>
    <div className="music-album-actions"><button className="music-primary" disabled={!tracks.length} onClick={() => handlePlay(0)}><Play size={18} fill="currentColor" />Play All</button><button className="music-secondary" disabled={!tracks.length} aria-label="Shuffle album" aria-pressed={playerState.isShuffle} onClick={onShuffle}><Shuffle size={18} />Shuffle</button></div>
    <div className="music-section-heading"><h2><MusicTextWizard text="Sacred tracks" animate={animateOnEntry} delay={.12} /></h2><span>{tracks.length} tracks</span></div>
    <ol className="music-track-list">{tracks.map((track, index) => {
      const active = playerState.album?.id === album.id && playerState.track?.id === track.id;
      return <motion.li key={track.id} initial={animateOnEntry && !reducedMotion ? { opacity: 0, y: 10 } : false} animate={{ opacity: 1, y: 0 }}
        transition={{ duration: .3, delay: animateOnEntry ? Math.min(index * .045, .22) : 0, ease: [.22, 1, .36, 1] }}>
        <button className="music-track" data-active={active} onClick={() => handlePlay(index)} aria-label={`Play ${track.title}`} aria-current={active ? 'true' : undefined}><span className="music-track-number">{active && playerState.isPlaying ? <AudioLines size={18} /> : String(index + 1).padStart(2, '0')}</span><span className="music-track-thumbnail" aria-hidden="true">{(track.cover_url || album.cover_url) ? <img src={track.cover_url || album.cover_url} alt="" loading="lazy" /> : <AudioLines size={20} />}</span><span className="music-track-text"><strong><MusicTextWizard text={track.title} animate={animateOnEntry} delay={Math.min(index * .025, .16)} /></strong><small>{track.duration || track.artist || album.artist || 'Devotional music'}</small></span><span className="music-track-play" aria-hidden="true"><Play size={15} fill="currentColor" /></span></button>
      </motion.li>;
    })}</ol>
    {!tracks.length && <p className="music-empty">No tracks in this album yet.</p>}
  </motion.section>;
};
