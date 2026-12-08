import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Music2 } from 'lucide-react';
import { filterChantPractices, practiceChantContent, type ChantPractice } from '../../lib/practiceChantCatalog';
import { getRepetitionTarget, isSafePlayableUrl } from '../../services/sadhana/practiceCatalog';
import { PracticeSession } from '../SadhanaPracticesView';
import { TempleOutline } from './musicUi';
import { audioManager } from './audioManager';
import { fmtSec, useAudioPlayer } from './useAudioPlayer';
import type { SupabaseAlbum } from './useSupabaseAudio';

function ChantArtwork({ practice }: { practice: ChantPractice }) {
  const [failed, setFailed] = useState(false);
  return <div className="music-artwork">{practice.cover_image_url && !failed
    ? <img src={practice.cover_image_url} alt={practice.name} loading="lazy" onError={() => setFailed(true)} />
    : <Music2 aria-label="Artwork unavailable" />}</div>;
}

export function AlbumChantCards({ practices, search, onSelect }: { practices: ChantPractice[]; search: string; onSelect: (practice: ChantPractice) => void }) {
  const rows = filterChantPractices(practices, search, 'mantra');
  return <><p className="music-count">{rows.length} {rows.length === 1 ? 'chant' : 'chants'}</p>
    <div className="music-grid">{rows.map(practice => <button key={practice.id} className="music-album-card" onClick={() => onSelect(practice)}>
      <div className="music-gallery-surface"><ChantArtwork practice={practice} /><div className="music-gallery-caption">
        <h2>{practice.name}</h2>{practice.subtitle && <p>{practice.subtitle}</p>}
        {practice.description && <p className="music-chant-description">{practice.description}</p>}
        <p>{[practice.duration_minutes ? `${practice.duration_minutes} min` : null, practice.difficulty].filter(Boolean).join(' · ')}</p>
        {practice.is_featured && <span className="music-eyebrow">Featured</span>}
      </div></div><TempleOutline />
    </button>)}</div>
    {!rows.length && <div className="music-empty"><h2>No chants available</h2><p>{search ? 'Try another search.' : 'Active Mantra practices will appear here when published.'}</p></div>}
  </>;
}

export function AlbumChantAudio({ practice, onProgress, disabled = false }: { practice: ChantPractice; onProgress?: (seconds: number, ended: boolean) => void; disabled?: boolean }) {
  const { state } = useAudioPlayer();
  const id = `practice-chant:${practice.id}`;
  const matches = state.type === 'chant' && state.album?.id === id;
  const callback = useRef(onProgress);
  callback.current = onProgress;
  useEffect(() => () => { if (audioManager.getSnapshot().album?.id === id) audioManager.stop(); }, [id]);
  useEffect(() => {
    if (disabled && matches) audioManager.pause();
  }, [disabled, matches]);
  useEffect(() => {
    if (matches && state.track?.id === `${id}:guided` && !state.error) {
      callback.current?.(state.currentSec, state.durationSec > 0 && state.currentSec >= state.durationSec && !state.isPlaying);
    }
  }, [matches, id, state.track?.id, state.currentSec, state.durationSec, state.isPlaying, state.error]);
  const media = [
    { key: 'guided', label: 'Guided audio', url: practice.guided_audio_url },
    { key: 'ambient', label: 'Ambient audio', url: practice.ambient_audio_url },
  ].filter(item => isSafePlayableUrl(item.url));
  if (!media.length) return <p className="music-count">Audio is unavailable for this practice.</p>;
  const play = (item: typeof media[number]) => {
    if (matches && state.track?.id === `${id}:${item.key}` && !state.error) { audioManager.togglePlay(); return; }
    const album: SupabaseAlbum = { id, title: practice.name, artist: '', description: practice.description || '', cover_url: practice.cover_image_url || '', status: 'Public', track_count: 1,
      tracks: [{ id: `${id}:${item.key}`, album_id: id, title: item.label, artist: practice.name, language: '', duration: '', is_premium: false, audio_url: item.url!, status: 'Active' }] };
    audioManager.setAutoPlayNext(false);
    audioManager.setRepeat(item.key === 'ambient');
    audioManager.playChant(album);
  };
  return <section className="music-chant-audio" aria-label="Chant audio">
    {media.map(item => <button className="music-secondary" key={item.key} disabled={disabled || (matches && state.loading)} onClick={() => play(item)}>
      {matches && state.track?.id === `${id}:${item.key}` && state.isPlaying ? 'Pause' : 'Play'} {item.label.toLowerCase()}
    </button>)}
    {matches && <><p role="status">{state.loading ? 'Loading audio…' : state.track?.title}</p>
      <input type="range" aria-label="Chant audio progress" min={0} max={state.durationSec || 0} step="0.1" value={Math.min(state.currentSec, state.durationSec || 0)} disabled={disabled || !state.durationSec} onChange={event => audioManager.seek(Number(event.target.value))} />
      <p>{fmtSec(state.currentSec)} / {fmtSec(state.durationSec)}</p>
      {state.error && <p role="alert">{state.error}</p>}</>}
  </section>;
}

export function AlbumChantDetail({ practice, preferredLanguage, onBack }: { practice: ChantPractice; preferredLanguage: string; onBack: () => void }) {
  const [started, setStarted] = useState(false);
  const content = practiceChantContent(practice, preferredLanguage);
  const target = getRepetitionTarget(practice);
  if (started) return <PracticeSession key={practice.id} practice={practice} preferredLanguage={preferredLanguage} albumChant
    onBack={onBack} onTabChange={() => {}} renderAudio={(onProgress, disabled) => <AlbumChantAudio practice={practice} onProgress={onProgress} disabled={disabled} />} />;
  return <section className="music-page music-chant-detail" aria-label="Chant details">
    <header className="music-topbar"><button className="music-icon" onClick={onBack} aria-label="Back to Chant"><ArrowLeft /></button><span className="music-eyebrow">CHANT</span></header>
    <ChantArtwork practice={practice} /><h1>{practice.name}</h1>
    {practice.subtitle && <h2>{practice.subtitle}</h2>}{practice.description && <p>{practice.description}</p>}
    {practice.difficulty && <p>Difficulty: {practice.difficulty}</p>}
    {practice.duration_minutes && <p>Recommended duration: {practice.duration_minutes} minutes</p>}
    {target && <p>Repetition target: {target}</p>}
    {typeof practice.category_config.count_preset === 'number' && <p>Default repetition count: {practice.category_config.count_preset}</p>}
    {([['Instructions', content.instructions], ['Mantra', content.originalText], ['Transliteration', content.transliteration], ['Meaning', content.meaning], ['Counter instructions', content.counterInstructions]] as const).map(([title, text]) => text && <section key={title}><h2>{title}</h2><p>{text}</p></section>)}
    {!!practice.benefits.length && <section><h2>Benefits</h2><ul>{practice.benefits.map((benefit, index) => <li key={index}>{benefit}</li>)}</ul></section>}
    <AlbumChantAudio practice={practice} />
    <button className="music-primary" onClick={() => setStarted(true)}>Begin practice</button>
  </section>;
}
