import React, { useLayoutEffect, useRef } from 'react';
import { motion, useAnimationControls, useReducedMotion } from 'motion/react';
import { ArrowUpRight, Play } from 'lucide-react';
import { SupabaseAlbum } from './useSupabaseAudio';
import { PlayerState } from './useAudioPlayer';
import { AlbumArtwork, MusicCategory, MusicCategoryBounds, MusicSkeleton, MusicTextWizard, TempleOutline } from './musicUi';
type TransitionPhase = 'forward' | 'settled' | 'reversePending' | 'reverse';
interface Props {
  albums: SupabaseAlbum[]; loading: boolean; error: string | null; playerState: PlayerState;
  onBrowse: (category: MusicCategory, icon?: HTMLImageElement, bounds?: MusicCategoryBounds) => void;
  onRegisterCategoryIcon: (category: MusicCategory, icon: HTMLImageElement | null) => void;
  activeCategory: MusicCategory | null; transitionPhase: TransitionPhase | null;
  entranceCycle: number;
  onSelectAlbum: (album: SupabaseAlbum) => void;
  onPlay: (album: SupabaseAlbum) => void; onResume: () => void; onRetry: () => void;
  animateEntrance: boolean;
}
interface CategoryCardProps {
  label: string; category: MusicCategory; icon: string; index: number; iconRef: React.RefCallback<HTMLImageElement>;
  activeCategory: MusicCategory | null; transitionPhase: TransitionPhase | null;
  animateEntrance: boolean; entranceCycle: number;
  onBrowse: Props['onBrowse'];
}
const MusicCategoryCard: React.FC<CategoryCardProps> = ({ label, category, icon, index, iconRef, activeCategory, transitionPhase, animateEntrance, entranceCycle, onBrowse }) => {
  const controls = useAnimationControls();
  const reducedMotion = useReducedMotion();
  const selected = category === activeCategory;
  const entryAnimation = useRef({ cycle: entranceCycle, enabled: animateEntrance });
  if (entryAnimation.current.cycle !== entranceCycle) entryAnimation.current = { cycle: entranceCycle, enabled: animateEntrance };
  const animateOnEntry = entryAnimation.current.enabled;
  useLayoutEffect(() => {
    const final = { opacity: 1, scale: 1, x: 0 };
    if (reducedMotion) {
      controls.set(selected || transitionPhase !== 'forward' ? final : { ...final, opacity: 0, scale: .97 });
    } else if (transitionPhase === 'reversePending') {
      controls.set(selected ? final : { ...final, opacity: 0, scale: .97 });
    } else if (transitionPhase === 'forward') {
      void controls.start(selected ? final : { ...final, opacity: 0, scale: .97 }, { duration: .38, ease: [.42, 0, .58, 1] });
    } else if (transitionPhase === 'reverse') {
      void controls.start(final, { duration: .42, ease: [.42, 0, .58, 1] });
    } else if (animateOnEntry) {
      controls.set({ opacity: 0, scale: 1, x: index < 2 ? -18 : 18 });
      void controls.start(final, { duration: .46, delay: .46 + index * .07, ease: [.22, 1, .36, 1] });
    } else {
      controls.set(final);
    }
    return () => controls.stop();
  }, [activeCategory, animateOnEntry, controls, entranceCycle, index, reducedMotion, selected, transitionPhase]);
  return <motion.button initial={transitionPhase === 'reversePending' && !selected ? { opacity: 0, scale: .97 } :
    animateEntrance && !reducedMotion ? { opacity: 0, x: index < 2 ? -18 : 18 } : false}
    animate={controls} onClick={event => {
      const image = event.currentTarget.querySelector('img');
      if (image) {
        const rect = image.getBoundingClientRect();
        onBrowse(category, image, { left: rect.left, top: rect.top, width: rect.width, height: rect.height });
      }
    }}>
    <TempleOutline /><span><img ref={iconRef} src={icon} alt=""
      style={{ visibility: selected && transitionPhase ? 'hidden' : 'visible' }} /></span>
    <span key={`category-label:${entranceCycle}`} className="music-category-label"><MusicTextWizard text={label} animate={animateEntrance} delay={.52 + index * .035} /></span>
  </motion.button>;
};
export const MusicHomeScreen: React.FC<Props> = ({ albums, loading, error, playerState, onBrowse, onRegisterCategoryIcon, activeCategory, transitionPhase, entranceCycle, onSelectAlbum, onPlay, onResume, onRetry, animateEntrance }) => {
  const reducedMotion = useReducedMotion();
  const featured = albums.find(a => a.tracks?.length) ?? albums[0];
  const iconRefCallbacks = useRef(new Map<MusicCategory, React.RefCallback<HTMLImageElement>>());
  const heroControls = useAnimationControls();
  const entryAnimation = useRef({ cycle: entranceCycle, enabled: animateEntrance });
  if (entryAnimation.current.cycle !== entranceCycle) entryAnimation.current = { cycle: entranceCycle, enabled: animateEntrance };
  const animateOnEntry = entryAnimation.current.enabled;
  useLayoutEffect(() => {
    if (animateOnEntry && !reducedMotion) {
      heroControls.set({ opacity: 0, y: 8 });
      void heroControls.start({ opacity: 1, y: 0 }, { duration: .48, ease: [.22, 1, .36, 1] });
    } else {
      heroControls.set({ opacity: 1, y: 0 });
    }
    return () => heroControls.stop();
  }, [animateOnEntry, entranceCycle, heroControls, reducedMotion]);
  const categories = [
    { label: 'Albums', category: 'All', icon: '/albums.png' },
    { label: 'Chants', category: 'Chants', icon: '/assets/inner-flame/chant.png' },
    { label: 'Stotrams', category: 'Stotrams', icon: '/lotus.png' },
    { label: 'Bhajans', category: 'Bhajans', icon: '/assets/inner-flame/music.png' },
  ] as const;
  return <section className="music-page music-home" aria-label="Music Home">
    <figure className="music-temple-hero"><motion.img src="/devotee.png" alt="Devotees praying in a sunlit golden temple" fetchPriority="high" width="941" height="1672"
      initial={animateOnEntry && !reducedMotion ? { opacity: 0, y: 8 } : false} animate={heroControls} /><figcaption className="music-hero-copy">
      <span key={`eyebrow:${entranceCycle}`}><MusicTextWizard text="DEVOTIONAL MUSIC" className="music-eyebrow" mode="characters" animate={animateOnEntry} delay={.18} /></span>
      <h1><span key={`heading:${entranceCycle}`}><MusicTextWizard text="Devotional Music" animate={animateOnEntry} delay={.27} /></span></h1>
      <motion.p key={`tagline:${entranceCycle}`} initial={animateOnEntry && !reducedMotion ? { opacity: 0, y: 7 } : false} animate={{ opacity: 1, y: 0 }}
        transition={{ duration: .36, delay: .36, ease: [.22, 1, .36, 1] }}>Sacred melodies for an inner awakening.</motion.p>
    </figcaption></figure>
    <div className="music-home-soundmark" aria-hidden="true">{Array.from({ length: 21 }, (_, i) => <i key={i} style={{ height: `${3 + 21 * Math.exp(-Math.pow((i - 10) / 5, 2)) * (i % 2 ? .65 : 1)}px` }} />)}</div>
    <nav className="music-categories" aria-label="Music categories">{categories.map(({ label, category, icon }, index) => {
      let iconRef = iconRefCallbacks.current.get(category);
      if (!iconRef) {
        iconRef = element => onRegisterCategoryIcon(category, element);
        iconRefCallbacks.current.set(category, iconRef);
      }
      return <MusicCategoryCard key={label} label={label} category={category} icon={icon} index={index} iconRef={iconRef}
        activeCategory={activeCategory} transitionPhase={transitionPhase} animateEntrance={animateOnEntry} entranceCycle={entranceCycle} onBrowse={onBrowse} />;
    })}</nav>
    {playerState.track && playerState.album && <section className="music-continue"><div className="music-section-heading"><h2><span key={`continue-heading:${entranceCycle}`}><MusicTextWizard text="Continue listening" animate={animateOnEntry} /></span></h2><button onClick={() => onBrowse('All')}>See all <ArrowUpRight size={15} /></button></div><button className="music-resume" onClick={onResume}><AlbumArtwork album={playerState.album} /><span><strong key={`${playerState.track.id}:${entranceCycle}`}><MusicTextWizard text={playerState.track.title} /></strong><small key={`${playerState.album.id}:${entranceCycle}`}><MusicTextWizard text={playerState.album.title} /></small><progress aria-label="Listening progress" value={playerState.currentSec} max={playerState.durationSec || 1} /></span><Play size={20} /><span className="sr-only">Resume playback</span></button></section>}
    <div className="music-section-heading"><h2><span key={`featured-heading:${entranceCycle}`}><MusicTextWizard text="Featured album" animate={animateOnEntry} /></span></h2><button onClick={() => onBrowse('All')} aria-label="Sacred Music: view all albums">See all <ArrowUpRight size={15} /></button></div>
    {loading ? <MusicSkeleton /> : error ? <div className="music-empty" role="alert"><p>We couldn’t load your music.</p><button onClick={onRetry}>Try again</button></div> : featured ? <article className="music-featured music-featured-gallery"><button className="music-featured-info" onClick={() => onSelectAlbum(featured)}><AlbumArtwork album={featured} /><span className="music-featured-caption"><small className="music-eyebrow">SACRED COLLECTION</small><h3><span key={`${featured.id}:${entranceCycle}`}><MusicTextWizard text={featured.title} animate={animateOnEntry} /></span></h3><p><span key={`${featured.id}:description:${entranceCycle}`}><MusicTextWizard text={featured.description || `${featured.tracks?.length ?? featured.track_count} tracks`} animate={animateOnEntry} /></span></p></span></button><button className="music-icon music-gold" disabled={!featured.tracks?.length} aria-label={`Play ${featured.title}`} onClick={() => onPlay(featured)}><Play size={18} fill="currentColor" /></button></article> : <p className="music-empty">New collections will appear here when published.</p>}

  </section>;
};
