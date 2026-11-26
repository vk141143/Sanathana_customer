import React from 'react';
import { Music2 } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import type { SupabaseAlbum } from './useSupabaseAudio';

export const musicCategories = {
  Chants: ['chant', 'mantra', 'gayatri', 'namah', 'namo'],
  Stotrams: ['stotram', 'stotra', 'ashtakam', 'suktam', 'chalisa', 'kavacham'],
  Bhajans: ['bhajan', 'kirtan', 'keerthan'],
  Vishnu: ['vishnu', 'narayana'], Shiva: ['shiva', 'siva'],
  Devi: ['devi', 'durga', 'lakshmi', 'saraswati'], Rama: ['rama'], Krishna: ['krishna'],
};
export type MusicCategory = 'All' | keyof typeof musicCategories;
export interface MusicCategoryBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}
export function albumMatches(album: SupabaseAlbum, category: MusicCategory) {
  const text = [album.title, album.artist, album.description, ...album.tracks?.map(t => t.title) ?? []].join(' ').toLowerCase();
  return category === 'All' || musicCategories[category].some(word => new RegExp(`\\b${word}`, 'i').test(text));
}
export function MusicTextWizard({ text, className, mode = 'words', animate = true, delay = 0 }: {
  text: string | null | undefined; className?: string; mode?: 'words' | 'characters'; animate?: boolean; delay?: number;
}) {
  const reducedMotion = useReducedMotion();
  const content = text ?? '';
  if (!animate || reducedMotion) return <span className={className}>{content}</span>;
  const parts = mode === 'characters' ? Array.from(content) : content.split(/(\s+)/);
  return <span className={className} aria-label={content}>
    {parts.map((part, index) => part.trim() ? <motion.span key={`${index}:${part}`} aria-hidden="true"
      className="music-text-wizard-part" initial={{ opacity: .5, y: 4 }} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: .28, delay: delay + Math.min(index * .022, .2), ease: [.22, 1, .36, 1] }}>{part}</motion.span> : part)}
  </span>;
}
export function AlbumArtwork({ album, className = '' }: { album: SupabaseAlbum; className?: string }) {
  return <div className={`music-artwork ${className}`}>
    {album.cover_url ? <img src={album.cover_url} alt={album.title} loading="lazy" /> : <Music2 aria-label="Album artwork unavailable" />}
  </div>;
}
export function TrackSkeleton() {
  return <div className="music-track-skeleton" role="status" aria-label="Loading album and songs"><span className="sr-only">Loading album and songs</span><div className="music-track-skeleton-cover" />{[0, 1, 2, 3].map(i => <div className="music-track-skeleton-row" key={i}><i /><span><b /><b /></span></div>)}</div>;
}
export function MusicSkeleton() {
  return <div className="music-skeleton" role="status" aria-label="Loading music albums"><span className="sr-only">Loading music albums</span>{[0, 1, 2, 3].map(i => <div key={i}><i /><b /><b /></div>)}</div>;
}

// One shared, scalable architectural silhouette for the music collection.
const templeArch = 'M .5 .008 C .45 .045 .43 .055 .36 .075 C .29 .085 .26 .105 .23 .14 C .12 .15 .035 .23 .025 .33 L .025 .9 Q .025 .985 .13 .985 L .87 .985 Q .975 .985 .975 .9 L .975 .33 C .965 .23 .88 .15 .77 .14 C .74 .105 .71 .085 .64 .075 C .57 .055 .55 .045 .5 .008 Z';
export function TempleClipDefinition() {
  return <svg width="0" height="0" aria-hidden="true" className="music-clip-defs"><defs><clipPath id="harived-temple-arch" clipPathUnits="objectBoundingBox"><path d={templeArch} /></clipPath></defs></svg>;
}
export function TempleOutline() {
  return <svg className="music-temple-outline" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><path d={templeArch} fill="none" stroke="currentColor" strokeWidth=".006" /><path d={templeArch} transform="translate(.012 .012) scale(.976 .976)" fill="none" stroke="currentColor" strokeWidth=".002" opacity=".5" /></svg>;
}
