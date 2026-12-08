import React, { useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, Search, X, Play } from 'lucide-react';
import { SupabaseAlbum } from './useSupabaseAudio';
import { AlbumArtwork, albumMatches, MusicCategory, MusicSkeleton, MusicTextWizard, TempleOutline } from './musicUi';

interface Props {
  chantContent?: React.ReactNode;
  albums: SupabaseAlbum[]; loading: boolean; error: string | null;
  onSelectAlbum: (album: SupabaseAlbum) => void; onBack: () => void; onRetry: () => void;
  search: string; onSearch: (value: string) => void;
  category: MusicCategory; onCategory: (value: MusicCategory) => void;
  categoryIcon: string; sharedIconVisible: boolean; animateEntrance: boolean;
}
export const AudioAlbumsScreen: React.FC<Props> = ({ chantContent, albums, loading, error, onSelectAlbum, onBack, onRetry, search, onSearch, category, onCategory, categoryIcon, sharedIconVisible, animateEntrance }) => {
  const [searchOpen, setSearchOpen] = useState(!!search);
  const reducedMotion = useReducedMotion();
  const animateOnEntry = useRef(animateEntrance).current;
  const animatedAlbums = useRef(new Set<string>());
  const initialised = useRef(false);
  const categories: MusicCategory[] = ['All', ...(['Vishnu', 'Shiva', 'Devi', 'Rama', 'Krishna', 'Chant', 'Stotrams', 'Bhajans'] as MusicCategory[]).filter(c => c === 'Chant' || albums.some(a => albumMatches(a, c as MusicCategory))) as MusicCategory[]];
  if (!categories.includes(category)) categories.push(category);
  const filtered = albums.filter(a => albumMatches(a, category) && [a.title, a.artist, a.description, ...a.tracks?.map(t => t.title) ?? []].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const categoryDescription: Partial<Record<MusicCategory, string>> = {
    All: 'Sacred collections for prayer and reflection.',
    Chant: 'Mantras and invocations for a focused mind.',
    Stotrams: 'Traditional hymns in praise of the divine.',
    Bhajans: 'Devotional songs for prayer and reflection.',
  };
  const description = categoryDescription[category] ?? `Devotional collections for ${category}.`;
  if (!initialised.current) {
    if (!animateEntrance) filtered.forEach(album => animatedAlbums.current.add(album.id));
    initialised.current = true;
  }
  return <motion.section className="music-page music-albums" aria-label="Music Albums"
    initial={animateOnEntry && !reducedMotion ? { opacity: 0, y: 7 } : false} animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: 5, transition: { duration: .2, ease: [.22, 1, .36, 1] } }}
    transition={{ duration: .32, ease: [.22, 1, .36, 1] }}>
    <header className="music-topbar">
      <button className="music-icon" onClick={onBack} aria-label="Back to Music Home"><ArrowLeft /></button>
      <span className={`music-category-icon-slot${sharedIconVisible ? ' music-category-icon-hidden' : ''}`} aria-hidden="true"><img src={categoryIcon} alt="" /></span>
      <button className="music-icon" aria-label="Search albums" aria-expanded={searchOpen} onClick={() => setSearchOpen(value => !value)}><Search size={22} /></button>
    </header>
    <div className="music-gallery-heading"><h1><MusicTextWizard text={category === 'All' ? 'Music Albums' : category} animate={animateOnEntry} /></h1>
      <p><MusicTextWizard text={description} animate={animateOnEntry} delay={.1} /></p>
    </div>
    {searchOpen && <label className="music-search"><Search size={19} /><input autoFocus type="search" aria-label="Search music albums" placeholder="Search albums or tracks" value={search} onChange={e => onSearch(e.target.value)} />{search && <button aria-label="Clear search" onClick={() => onSearch('')}><X size={18} /></button>}</label>}
    <div className="music-filters" aria-label="Album categories">{categories.map(c => <button key={c} aria-pressed={category === c} onClick={() => onCategory(c)}><MusicTextWizard text={c} animate={category === c} /></button>)}</div>
    {category === 'Chant' ? chantContent : loading ? <MusicSkeleton /> : error ? <div className="music-empty" role="alert"><p>We couldnÃ¢â‚¬â„¢t load your albums.</p><button className="music-primary" onClick={onRetry}>Try again</button></div> : <>
      <p className="music-count">{filtered.length} {filtered.length === 1 ? 'collection' : 'collections'}</p>
      <div className="music-grid"><AnimatePresence>
        {filtered.map((album, index) => {
          const shouldAnimate = !reducedMotion && !animatedAlbums.current.has(album.id);
          animatedAlbums.current.add(album.id);
          return <motion.button layout={!reducedMotion} initial={shouldAnimate ? { opacity: 0, x: index % 2 === 0 ? -14 : 14, y: 14, scale: .985 } : false}
            animate={{ opacity: 1, x: 0, y: 0, scale: 1 }} exit={{ opacity: 0, y: -5, transition: { duration: .14 } }}
            transition={{ duration: .3, delay: shouldAnimate ? Math.min(index * .05, .2) : 0, ease: [.22, 1, .36, 1] }}
            className="music-album-card" key={album.id} onClick={() => onSelectAlbum(album)}>
        <div className="music-gallery-surface"><AlbumArtwork album={album} /><div className="music-gallery-caption"><h2><MusicTextWizard text={album.title} animate={shouldAnimate} /></h2><p>{album.tracks?.length ?? album.track_count} tracks</p><span className="music-gallery-open" aria-hidden="true"><Play size={14} fill="currentColor" /></span></div></div>
        <TempleOutline />
          </motion.button>;
        })}
      </AnimatePresence></div>
      {!filtered.length && <div className="music-empty"><h2>No albums found</h2><p>Try another search or category.</p><button onClick={() => { onSearch(''); onCategory('All'); }}>View all albums</button></div>}
    </>}
  </motion.section>;
};
