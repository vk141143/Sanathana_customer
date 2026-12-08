import {
  ArrowLeft, BookOpen, Flower2, ScrollText, Check, ChevronRight, Heart, Languages, ListMusic,
  Pause, Play, Repeat2, Search, Settings, Shuffle, SkipBack,
  SkipForward, SlidersHorizontal, Sparkles, X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { TranslationAudioControl } from '../TranslationAudioControl';
import { SlokaContent, SlokaLanguageSelector } from '../scriptures/SlokaContent';
import { SlokaContentMenu } from '../scriptures/SlokaContentMenu';
import type { SlokaSection } from '../scriptures/SlokaContent';
import { JapaMalaVisualization } from '../sadhana/JapaMalaVisualization';
import { audioManager } from '../audio/audioManager';
import { fmtSec, useAudioPlayer } from '../audio/useAudioPlayer';
import {
  chantDetails, chantLibrary, type Chant, type ChantCategory, type ChantMedia,
  type ChantTranslation, type ChantType,
} from '../../lib/chant';
import {
  FALLBACK_SCRIPTURE_IMAGE, fetchPublishedChapters, fetchPublishedScriptureCounts,
  fetchPublishedScriptures, fetchPublishedSlokas, fetchSlokaJson, loadChapterVersesForLanguage, parseVersePayload,
} from '../../lib/scriptureLibrary';
import type {
  DynamicVerse, PublishedChapter, PublishedScripture, PublishedScriptureCounts,
} from '../../lib/scriptureLibrary';
import { getSlokaAudioReference, hasSlokaAudio, resolveSlokaAudioUrl } from '../../lib/slokaAudio';
import {
  CHANT_EXPERIENCE_LANGUAGES as LANGUAGES, DEFAULT_CHANT_SETTINGS, normalizeChantSettings,
} from '../../lib/chantExperienceSettings';
import type { ChantExperienceSettings } from '../../lib/chantExperienceSettings';
import type { SlokaMetadata } from '../../lib/slokaMetadata';
import type { ReadingProgress } from '../../types';
import { useAndroidBackHandler } from '../../lib/androidBack';
import { createPracticeChantCatalogue, filterChantPractices, practiceChantArtwork, practiceChantContent, practiceChantCounter, practiceChantMeaningContent, practiceChantMedia, PRACTICE_CHANT_MEANING_LANGUAGES, type ChantPractice } from '../../lib/practiceChantCatalog';
import { supabase } from '../../lib/supabase';
import { getPracticeTarget } from '../../services/sadhana/practiceCatalog';
import './chantExperience.css';

type ChantScreen =
  | 'home'
  | 'scriptures'
  | 'chapters'
  | 'slokas'
  | 'player'
  | 'chant-list'
  | 'chant-detail'
  | 'audio-settings'
  | 'my-chanting'
  | 'settings';
type PlayerTab = 'lyrics' | 'meaning' | 'reference';
type PracticeChantTab = 'chant' | 'meaning' | 'details';
type PracticeMeaningLanguage = keyof typeof PRACTICE_CHANT_MEANING_LANGUAGES;
type MyChantingTab = 'history' | 'favourites' | 'downloads';

interface ChantSavedItem {
  key: string;
  kind: 'sloka' | 'chant';
  itemId: string;
  title: string;
  subtitle: string;
  artwork: string;
  audioUrl: string;
  currentSec: number;
  durationSec: number;
  updatedAt: string;
  scriptureId?: string;
  chapterId?: string;
}

interface Continuation {
  scripture: PublishedScripture;
  chapter: PublishedChapter;
}

interface Props {
  entryPoint?: 'chanting' | 'library';
  onReadingProgressChange?: (progress: { scripture_id: string; chapter_id: string; verse_number: number; language: string }) => void;
  onDetailScreenChange?: (isDetailScreen: boolean) => void;
  onClose: () => void;
  userId: string;
  readingProgress: ReadingProgress | null;
  preferredLanguage: string;
  onPreferredLanguageChange: (language: string) => void;
  bookmarks: string[];
  onToggleBookmark: (verseId: string) => void;
  onNavigateToMusic: () => void;
  notes?: Record<string, string>;
  onSaveNote?: (id: string, text: string) => void;
}

const SETTINGS_KEY = 'harived:chant:settings:v1';
const mantraPracticeCatalogue = createPracticeChantCatalogue(supabase, 'mantra');
function normalizePracticeMeaningLanguage(language: string): PracticeMeaningLanguage | null {
  const code = language.trim().toLowerCase().split(/[-_]/)[0];
  return Object.keys(PRACTICE_CHANT_MEANING_LANGUAGES)
    .find((supported): supported is PracticeMeaningLanguage => supported === code) ?? null;
}
const SUPPORTED_SCREENS = new Set<ChantScreen>([
  'home', 'scriptures', 'chapters', 'slokas', 'player', 'chant-list', 'chant-detail',
  'audio-settings', 'my-chanting', 'settings',
]);

function readSettings(storageKey: string, fallbackLanguage: string): { settings: ChantExperienceSettings; error: string | null } {
  try {
    const stored = localStorage.getItem(storageKey);
    return {
      settings: stored ? normalizeChantSettings(JSON.parse(stored), fallbackLanguage)
        : { ...DEFAULT_CHANT_SETTINGS, language: LANGUAGES[fallbackLanguage] ? fallbackLanguage : 'en' },
      error: null,
    };
  } catch {
    return {
      settings: { ...DEFAULT_CHANT_SETTINGS, language: LANGUAGES[fallbackLanguage] ? fallbackLanguage : 'en' },
      error: 'Chanting preferences could not be read from this device.',
    };
  }
}

function readSavedItems(storageKey: string): { items: ChantSavedItem[]; error: string | null } {
  try {
    const stored = localStorage.getItem(storageKey);
    if (!stored) return { items: [], error: null };
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) throw new Error('Stored items are invalid.');
    const items = parsed.filter((item): item is ChantSavedItem =>
      !!item && typeof item === 'object' && typeof item.key === 'string' &&
      (item.kind === 'sloka' || item.kind === 'chant') && typeof item.itemId === 'string' &&
      typeof item.title === 'string' && typeof item.subtitle === 'string' &&
      typeof item.artwork === 'string' && typeof item.audioUrl === 'string' &&
      typeof item.currentSec === 'number' && typeof item.durationSec === 'number' &&
      typeof item.updatedAt === 'string');
    return { items, error: null };
  } catch {
    return { items: [], error: 'Saved Chanting items could not be read from this device.' };
  }
}

function imageIsAvailable(url: string | null | undefined): url is string {
  return !!url && url !== FALLBACK_SCRIPTURE_IMAGE;
}

function isPublicAudioUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

function slokaAudioSource(sloka: SlokaMetadata) {
  return {
    audioUrl: sloka.audio_url,
    audioR2Path: sloka.audio_r2_path,
    audioR2Key: sloka.audio_r2_key,
  };
}

function languageData(payload: unknown, language: string): Record<string, unknown> {
  if (!payload || typeof payload !== 'object') return {};
  const row = payload as { languages?: Record<string, unknown> };
  const exact = row.languages?.[language];
  if (exact && typeof exact === 'object') return exact as Record<string, unknown>;
  return {};
}

function keyLearnings(payload: unknown, language: string): string[] {
  const row = languageData(payload, language);
  const value = row.key_learnings ?? row.keyLearnings ?? row.learning_points;
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string' && !!item.trim());
  return [];
}

function createSlokaAlbum(
  scripture: PublishedScripture,
  chapter: PublishedChapter,
  slokas: SlokaMetadata[],
): { album: NonNullable<ReturnType<typeof audioManager.getSnapshot>['album']>; ids: string[] } | null {
  const tracks = slokas
    .filter(sloka => hasSlokaAudio(slokaAudioSource(sloka), sloka.audio_status))
    .map(sloka => {
      const reference = getSlokaAudioReference(slokaAudioSource(sloka));
      if (!reference) return null;
      try {
        return {
          id: sloka.id,
          title: `Sloka ${sloka.verse_number}`,
          artist: scripture.name,
          album_id: chapter.id,
          language: 'sa',
          duration: String(sloka.audio_duration_seconds ?? ''),
          is_premium: false,
          audio_url: resolveSlokaAudioUrl(reference),
          cover_url: imageIsAvailable(scripture.cover_image_url) ? scripture.cover_image_url : undefined,
          status: 'Active' as const,
        };
      } catch {
        return null;
      }
    })
    .filter((track): track is NonNullable<typeof track> => !!track);
  if (!tracks.length) return null;
  return {
    album: {
      id: chapter.id,
      title: scripture.name,
      artist: chapter.title,
      description: `Chapter ${chapter.chapter_number} · ${chapter.title}`,
      cover_url: imageIsAvailable(scripture.cover_image_url) ? scripture.cover_image_url : '',
      status: 'Public',
      track_count: tracks.length,
      tracks,
    },
    ids: tracks.map(track => track.id),
  };
}

function Artwork({ url, title, className = '' }: { url?: string | null; title: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  return imageIsAvailable(url) && !failed
    ? <img className={`chant-exp-art ${className}`} src={url} alt={`${title} artwork`} loading="lazy" onError={() => setFailed(true)} />
    : <div className={`chant-exp-art chant-exp-art-placeholder ${className}`} aria-label={`${title} artwork unavailable`}>
        <span aria-hidden="true">ॐ</span>
      </div>;
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="chant-exp-empty">
    <Sparkles size={24} aria-hidden="true" />
    <h3>{title}</h3>
    <p>{detail}</p>
  </div>;
}

function Header({
  title, onBack, onClose, isHome = false, closeLabel = 'Close Chanting',
}: {
  title: string;
  onBack: () => void;
  onClose: () => void;
  isHome?: boolean;
  closeLabel?: string;
}) {
  return <header className="chant-exp-header">
    {isHome
      ? <span className="chant-exp-brand" aria-label="Harived">HARIVED</span>
      : <button type="button" className="chant-exp-icon-button" onClick={onBack} aria-label="Go back"><ArrowLeft size={20} /></button>}
    <h1>{title}</h1>
    <button type="button" className="chant-exp-icon-button" onClick={onClose} aria-label={closeLabel}><X size={20} /></button>
  </header>;
}

function ToggleRow({
  label, detail, checked, onChange, disabled = false,
}: {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
}) {
  return <button type="button" role="switch" aria-checked={checked} disabled={disabled}
    className="chant-exp-toggle-row" onClick={onChange}>
    <span><strong>{label}</strong>{detail && <small>{detail}</small>}</span>
    <span className={`chant-exp-switch${checked ? ' is-on' : ''}`} aria-hidden="true"><i /></span>
  </button>;
}

export function ChantHomeSection({
  onClose, onNavigateToMusic, userId, readingProgress, preferredLanguage, onPreferredLanguageChange, bookmarks, onToggleBookmark, onDetailScreenChange,
  entryPoint = 'chanting', onReadingProgressChange,
}: Props) {
  const isLibrary = entryPoint === 'library';
  const userKey = encodeURIComponent(userId || 'authenticated-user');
  const settingsStorageKey = `${SETTINGS_KEY}:${userKey}`;
  const historyStorageKey = `harived:chant:history:v1:${userKey}`;
  const favouritesStorageKey = `harived:chant:favourites:v1:${userKey}`;
  const [storedSettings] = useState(() => readSettings(settingsStorageKey, preferredLanguage));
  const [settings, setSettings] = useState(() => isLibrary
    ? { ...storedSettings.settings, language: LANGUAGES[preferredLanguage] ? preferredLanguage : 'en' }
    : storedSettings.settings);
  const [storageError, setStorageError] = useState<string | null>(storedSettings.error);
  const [historyItems, setHistoryItems] = useState<ChantSavedItem[]>([]);
  const [favouriteItems, setFavouriteItems] = useState<ChantSavedItem[]>([]);
  const [screen, setScreen] = useState<ChantScreen>(isLibrary ? 'scriptures' : 'home');
  useLayoutEffect(() => {
    onDetailScreenChange?.((isLibrary ? ['player', 'audio-settings'] : ['chapters', 'slokas', 'player', 'chant-detail', 'audio-settings']).includes(screen));
    return () => onDetailScreenChange?.(false);
  }, [screen, onDetailScreenChange, isLibrary]);
  const [playerTab, setPlayerTab] = useState<PlayerTab>('lyrics');
  const [slokaSection, setSlokaSection] = useState<SlokaSection>('lyrics');
  const [practiceChantTab, setPracticeChantTab] = useState<PracticeChantTab>('chant');
  const [practiceMeaningLanguage, setPracticeMeaningLanguage] = useState<PracticeMeaningLanguage>(() =>
    normalizePracticeMeaningLanguage(preferredLanguage) ??
    normalizePracticeMeaningLanguage(storedSettings.settings.language) ?? 'en');
  const [myTab, setMyTab] = useState<MyChantingTab>('history');
  const [scriptures, setScriptures] = useState<PublishedScripture[]>([]);
  const [scriptureCounts, setScriptureCounts] = useState<Record<string, PublishedScriptureCounts>>({});
  const [homeChants, setHomeChants] = useState<Chant[]>([]);
  const [categories, setCategories] = useState<ChantCategory[]>([]);
  const [selectedScripture, setSelectedScripture] = useState<PublishedScripture | null>(null);
  const [selectedChapter, setSelectedChapter] = useState<PublishedChapter | null>(null);
  const [selectedSloka, setSelectedSloka] = useState<SlokaMetadata | null>(null);
  const [chapters, setChapters] = useState<PublishedChapter[]>([]);
  const [slokas, setSlokas] = useState<SlokaMetadata[]>([]);
  const [verses, setVerses] = useState<DynamicVerse[]>([]);
  const [rawVerse, setRawVerse] = useState<unknown>(null);
  const [rawVerseSlokaId, setRawVerseSlokaId] = useState('');
  const [rawVerseError, setRawVerseError] = useState('');
  const [continuation, setContinuation] = useState<Continuation | null>(null);
  const [scriptureSearch, setScriptureSearch] = useState('');
  const [scriptureCategory, setScriptureCategory] = useState('all');
  const [scriptureDetailsTab, setScriptureDetailsTab] = useState<'chapters' | 'about'>('chapters');
  const [chantListType, setChantListType] = useState<ChantType | ''>('');
  const [chantSearch, setChantSearch] = useState('');
  const [chantCategory, setChantCategory] = useState('');
  const [chantPage, setChantPage] = useState(0);
  const [listedChants, setListedChants] = useState<Chant[]>([]);
  const [listedPracticeChants, setListedPracticeChants] = useState<ChantPractice[]>([]);
  const [selectedPracticeChant, setSelectedPracticeChant] = useState<ChantPractice | null>(null);
  const [practiceRepetitionCount, setPracticeRepetitionCount] = useState(0);
  const [practiceStarted, setPracticeStarted] = useState(false);
  const [selectedChant, setSelectedChant] = useState<Chant | null>(null);
  const [chantMedia, setChantMedia] = useState<ChantMedia[]>([]);
  const [chantTranslations, setChantTranslations] = useState<ChantTranslation[]>([]);
  const [meaningLanguage, setMeaningLanguage] = useState(preferredLanguage);
  const [audioLanguage, setAudioLanguage] = useState('original');
  const [loading, setLoading] = useState(true);
  const [homeRetry, setHomeRetry] = useState(0);
  const [chantRetry, setChantRetry] = useState(0);
  const [homeError, setHomeError] = useState('');
  const [contentError, setContentError] = useState('');
  const [contentLoading, setContentLoading] = useState(false);
  const [verseLoading, setVerseLoading] = useState(false);
  const [playerEntry, setPlayerEntry] = useState<ChantSavedItem | null>(null);
  const { state: playerState } = useAudioPlayer();
  const playerStateRef = useRef(playerState);
  const verseCache = useRef(new Map<string, DynamicVerse[]>());
  const trackItems = useRef(new Map<string, ChantSavedItem>());
  const historyRef = useRef<ChantSavedItem[]>([]);
  const favouritesRef = useRef<ChantSavedItem[]>([]);
  const lastHistoryCheckpoint = useRef('');
  const pendingResume = useRef<{ trackId: string; seconds: number } | null>(null);
  const popHandlerRef = useRef<() => void>(() => {});
  playerStateRef.current = playerState;

  useEffect(() => {
    const savedHistory = readSavedItems(historyStorageKey);
    const savedFavourites = readSavedItems(favouritesStorageKey);
    historyRef.current = savedHistory.items;
    favouritesRef.current = savedFavourites.items;
    setHistoryItems(savedHistory.items);
    setFavouriteItems(savedFavourites.items);
    setStorageError(savedHistory.error || savedFavourites.error || storedSettings.error);
  }, [favouritesStorageKey, historyStorageKey, storedSettings.error]);

  useEffect(() => {
    try {
      localStorage.setItem(settingsStorageKey, JSON.stringify(settings));
      setStorageError(current => current === 'Chanting preferences could not be saved on this device.' ? null : current);
    } catch {
      setStorageError('Chanting preferences could not be saved on this device.');
    }
  }, [settings, settingsStorageKey]);

  useEffect(() => {
    audioManager.setChantVolume(settings.volume);
    audioManager.setAutoPlayNext(settings.autoPlayNext);
    if (playerStateRef.current.type === 'chant') audioManager.setRepeat(settings.repeatSloka);
  }, [settings.autoPlayNext, settings.repeatSloka, settings.volume]);

  const saveHistory = useCallback((item: ChantSavedItem) => {
    const next = [item, ...historyRef.current.filter(saved => saved.key !== item.key)].slice(0, 30);
    historyRef.current = next;
    setHistoryItems(next);
    try {
      localStorage.setItem(historyStorageKey, JSON.stringify(next));
      setStorageError(null);
    } catch {
      setStorageError('Listening history could not be saved on this device.');
    }
  }, [historyStorageKey]);

  const saveFavourites = useCallback((next: ChantSavedItem[]) => {
    favouritesRef.current = next;
    setFavouriteItems(next);
    try {
      localStorage.setItem(favouritesStorageKey, JSON.stringify(next));
      setStorageError(null);
    } catch {
      setStorageError('Favourites could not be saved on this device.');
    }
  }, [favouritesStorageKey]);

  const updateSettings = useCallback((patch: Partial<ChantExperienceSettings>) => {
    setSettings(current => ({ ...current, ...patch }));
  }, []);

  const navigate = useCallback((next: ChantScreen) => {
    window.history.pushState(
      isLibrary ? { ...window.history.state, libraryScriptureScreen: next }
        : { ...window.history.state, chantingExperience: true, chantingScreen: next },
      '',
    );
    setScreen(next);
  }, [isLibrary]);

  const closeOrBack = useCallback(() => {
    if (isLibrary) {
      if (screen === 'scriptures') onClose();
      else if (window.history.state?.libraryScriptureScreen) window.history.back();
      else setScreen('scriptures');
      return;
    }
    if (window.history.state?.chantingExperience) window.history.back();
    else onClose();
  }, [onClose, isLibrary, screen]);

  popHandlerRef.current = () => {
    if (isLibrary) {
      const next = window.history.state?.libraryScriptureScreen;
      setScreen(next && SUPPORTED_SCREENS.has(next) && selectedScripture ? next : 'scriptures');
      return;
    }
    const state = window.history.state as { chantingExperience?: boolean; chantingScreen?: string } | null;
    if (!state?.chantingExperience) {
      onClose();
      return;
    }
    setScreen(state.chantingScreen && SUPPORTED_SCREENS.has(state.chantingScreen as ChantScreen)
      ? state.chantingScreen as ChantScreen
      : 'home');
  };

  useEffect(() => {
    const onPopState = () => popHandlerRef.current();
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useAndroidBackHandler(() => {
    closeOrBack();
    return true;
  }, true, 1200);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setHomeError('');
    void Promise.all([
      fetchPublishedScriptures(),
      isLibrary ? Promise.resolve({ chants: [], categories: [] }) : chantLibrary('', '', 0, '', settings.language),
    ]).then(async ([scriptureRows, chantRows]) => {
      if (!active) return;
      setScriptures(scriptureRows);
      setHomeChants(chantRows.chants);
      setCategories(chantRows.categories);
      try {
        const counts = await fetchPublishedScriptureCounts(scriptureRows.map(row => row.id));
        if (active) setScriptureCounts(counts);
      } catch (error) {
        if (active) setHomeError(error instanceof Error ? error.message : 'Scripture counts could not be loaded.');
      }
    }).catch(error => {
      if (active) setHomeError(error instanceof Error ? error.message : 'Chanting content could not be loaded.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [settings.language, homeRetry, isLibrary]);

  const progressCallback = useRef(onReadingProgressChange);
  progressCallback.current = onReadingProgressChange;
  useEffect(() => {
    if (!isLibrary || screen !== 'player' || !selectedScripture || !selectedChapter || !selectedSloka) return;
    const timer = window.setTimeout(() => progressCallback.current?.({
      scripture_id: selectedScripture.id, chapter_id: selectedChapter.id,
      verse_number: selectedSloka.verse_number, language: settings.language,
    }), 1500);
    return () => window.clearTimeout(timer);
  }, [isLibrary, screen, selectedScripture, selectedChapter, selectedSloka, settings.language]);

  useEffect(() => {
    const progress = readingProgress;
    if (!progress?.scripture_id || !progress.chapter_id) {
      setContinuation(null);
      return;
    }
    const scripture = scriptures.find(item => item.id === progress.scripture_id);
    if (!scripture) return;
    let active = true;
    void fetchPublishedChapters(scripture.id).then(rows => {
      const chapter = rows.find(item => item.id === progress.chapter_id);
      if (active && chapter) setContinuation({ scripture, chapter });
    }).catch(error => {
      if (active) setHomeError(error instanceof Error ? error.message : 'Reading progress could not be loaded.');
    });
    return () => { active = false; };
  }, [readingProgress?.scripture_id, readingProgress?.chapter_id, scriptures]);

  useEffect(() => {
    if (screen !== 'chant-list') return;
    let active = true;
    setContentLoading(true);
    setContentError('');
    if (chantListType === 'mantra') {
      void mantraPracticeCatalogue.list()
        .then(rows => {
          if (!active) return;
          setListedPracticeChants(rows);
          setListedChants([]);
        })
        .catch(error => {
          if (active) setContentError(error instanceof Error ? error.message : 'The Chant catalogue could not be loaded.');
        })
        .finally(() => { if (active) setContentLoading(false); });
      return () => { active = false; };
    }
    void chantLibrary(chantSearch, chantCategory, chantPage, chantListType, settings.language)
      .then(result => {
        if (!active) return;
        setListedChants(result.chants);
        setCategories(result.categories);
      })
      .catch(error => {
        if (active) setContentError(error instanceof Error ? error.message : 'The Chant library could not be loaded.');
      })
      .finally(() => { if (active) setContentLoading(false); });
    return () => { active = false; };
  }, [screen, chantSearch, chantCategory, chantPage, chantListType, settings.language, chantRetry]);

  useEffect(() => {
    if (chantListType !== 'mantra') return;
    const refresh = () => {
      if (document.visibilityState === 'visible') setChantRetry(value => value + 1);
    };
    const channel = supabase.channel('chanting-mantra-practices')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sadhana_practices' }, refresh)
      .subscribe();
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      void supabase.removeChannel(channel);
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [chantListType]);

  useEffect(() => {
    if (!selectedScripture || !selectedChapter || !slokas.length) {
      setVerses([]);
      return;
    }
    let active = true;
    const cacheKey = `${selectedScripture.id}:${selectedChapter.id}:${settings.language}`;
    setVerseLoading(true);
    void loadChapterVersesForLanguage(
      selectedScripture.id,
      selectedChapter.id,
      settings.language,
      verseCache.current,
    ).then(rows => {
      if (active) setVerses(rows);
    }).catch(error => {
      if (active) setContentError(error instanceof Error ? error.message : 'Sloka text could not be loaded.');
    }).finally(() => {
      if (active) setVerseLoading(false);
    });
    return () => {
      active = false;
      if (!verseCache.current.has(cacheKey)) setVerseLoading(false);
    };
  }, [selectedScripture, selectedChapter, slokas, settings.language]);

  useEffect(() => {
    if (!selectedSloka) {
      setRawVerse(null);
      setRawVerseError('');
      return;
    }
    let active = true;
    setRawVerse(null);
    setRawVerseError('');
    void fetchSlokaJson(selectedSloka.json_url).then(payload => {
      if (active) { setRawVerse(payload); setRawVerseSlokaId(selectedSloka.id); }
    }).catch(() => {
      if (active) setRawVerseError('This Sloka text is temporarily unavailable.');
    });
    return () => { active = false; };
  }, [selectedSloka]);

  useEffect(() => {
    if (playerState.type !== 'chant' || !playerState.track ||
      (!playerState.isPlaying && playerState.currentSec <= 0)) return;
    const activeItem = trackItems.current.get(playerState.track.id);
    if (!activeItem) return;
    const key = `${activeItem.key}:${Math.floor(playerState.currentSec / 5)}:${playerState.isPlaying}`;
    if (lastHistoryCheckpoint.current === key) return;
    lastHistoryCheckpoint.current = key;
    saveHistory({
      ...activeItem,
      currentSec: playerState.currentSec,
      durationSec: playerState.durationSec || activeItem.durationSec,
      updatedAt: new Date().toISOString(),
    });
  }, [playerState.currentSec, playerState.durationSec, playerState.isPlaying, playerState.track, playerState.type, saveHistory]);

  useEffect(() => {
    if (playerState.type !== 'chant' || !playerState.track) return;
    const item = trackItems.current.get(playerState.track.id);
    if (!item) return;
    setPlayerEntry(item);
    if (item.kind === 'sloka') {
      const activeSloka = slokas.find(sloka => sloka.id === item.itemId);
      if (activeSloka) setSelectedSloka(activeSloka);
    }
  }, [playerState.track, playerState.type, slokas]);

  const scriptureCategories = useMemo(() => [...new Set(
    scriptures.map(item => item.category?.trim()).filter((value): value is string => !!value),
  )], [scriptures]);
  const visibleScriptures = useMemo(() => scriptures.filter(item =>
    (scriptureCategory === 'all' || item.category === scriptureCategory) &&
    `${item.name} ${item.description}`.toLowerCase().includes(scriptureSearch.trim().toLowerCase())
  ), [scriptures, scriptureCategory, scriptureSearch]);
  const currentVerse = useMemo(() => {
    if (!selectedSloka) return null;
    return verses.find(verse => verse.verseNumber === selectedSloka.verse_number) ??
      verses.find(verse => verse.id === selectedSloka.verse_id || verse.id === selectedSloka.id) ?? null;
  }, [selectedSloka, verses]);
  const selectedTranslation = chantTranslations.find(item => item.language_code === meaningLanguage) ?? null;
  const audioTracks = chantMedia.filter(item => item.media_type === 'audio' && !!item.public_url?.trim());
  const availableChantLanguages: string[] = Array.from(new Set<string>(
    audioTracks.map(item => item.language_code || 'original'),
  ));
  const chosenChantAudio = audioTracks.find(item =>
    audioLanguage === 'original'
      ? !item.language_code || item.language_code.toLowerCase() === 'sa'
      : item.language_code === audioLanguage
  ) ?? audioTracks.find(item => item.is_default) ?? audioTracks[0] ?? null;
  const chantCategoryName = categories.find(item => item.id === selectedChant?.category_id)?.name ?? '';
  const availableSlokaLanguages = Object.keys(
    (rawVerse && typeof rawVerse === 'object' && 'languages' in rawVerse
      ? (rawVerse as { languages?: Record<string, unknown> }).languages
      : {}) ?? {},
  ).filter(language => language in LANGUAGES);
  const favoriteSlokaId = selectedSloka?.verse_id || selectedSloka?.id || '';
  const isSlokaFavourite = !!favoriteSlokaId &&
    (bookmarks.includes(favoriteSlokaId) || (!isLibrary && favouriteItems.some(item => item.key === `sloka:${favoriteSlokaId}`)));
  const selectedChantFavoriteKey = selectedChant ? `chant:${selectedChant.id}` : '';
  const isChantFavourite = !!selectedChantFavoriteKey &&
    favouriteItems.some(item => item.key === selectedChantFavoriteKey);

  const getVerseRecord = (sloka: SlokaMetadata): DynamicVerse | null =>
    verses.find(verse => verse.verseNumber === sloka.verse_number) ??
    verses.find(verse => verse.id === sloka.verse_id || verse.id === sloka.id) ?? null;

  const openScriptureList = useCallback(() => {
    setScriptureSearch('');
    setScriptureCategory('all');
    navigate('scriptures');
  }, [navigate]);

  const openChantList = useCallback((type: ChantType | '') => {
    setSelectedPracticeChant(null);
    setPracticeRepetitionCount(0);
    setPracticeStarted(false);
    setChantListType(type);
    setChantSearch('');
    setChantCategory('');
    setChantPage(0);
    navigate('chant-list');
  }, [navigate]);

  const openScripture = useCallback(async (scripture: PublishedScripture) => {
    setSelectedScripture(scripture);
    setSelectedChant(null);
    setChantMedia([]);
    setChantTranslations([]);
    setSelectedChapter(null);
    setSelectedSloka(null);
    setChapters([]);
    setContentError('');
    setContentLoading(true);
    setScriptureDetailsTab('chapters');
    navigate('chapters');
    try {
      setChapters(await fetchPublishedChapters(scripture.id));
    } catch (error) {
      setContentError(error instanceof Error ? error.message : 'Unable to load chapters.');
    } finally {
      setContentLoading(false);
    }
  }, [navigate]);

  const openChapter = useCallback(async (chapter: PublishedChapter) => {
    if (!selectedScripture) return;
    setSelectedChapter(chapter);
    setSelectedSloka(null);
    setSlokas([]);
    setVerses([]);
    setContentError('');
    setContentLoading(true);
    navigate('slokas');
    try {
      setSlokas(await fetchPublishedSlokas(chapter.id));
    } catch (error) {
      setContentError(error instanceof Error ? error.message : 'Unable to load Slokas.');
    } finally {
      setContentLoading(false);
    }
  }, [navigate, selectedScripture]);

  const openSloka = useCallback((sloka: SlokaMetadata) => {
    setSelectedPracticeChant(null);
    setSelectedChant(null);
    setSelectedSloka(sloka);
    setPlayerTab('lyrics');
    setMeaningLanguage(settings.language);
    navigate('player');
  }, [navigate, settings.language]);

  const openPracticeChant = useCallback(async (practice: ChantPractice) => {
    setSelectedChant(null);
    setSelectedPracticeChant(practice);
    setPracticeRepetitionCount(0);
    setPracticeStarted(false);
    setPracticeChantTab('chant');
    setSelectedScripture(null);
    setSelectedChapter(null);
    setSelectedSloka(null);
    setContentError('');
    setContentLoading(true);
    navigate('chant-detail');
    try {
      setSelectedPracticeChant(await mantraPracticeCatalogue.detail(practice.id));
    } catch (error) {
      setContentError(error instanceof Error ? error.message : 'Unable to load this Chant.');
    } finally {
      setContentLoading(false);
    }
  }, [navigate]);

  const openChant = useCallback(async (chant: Chant) => {
    setSelectedPracticeChant(null);
    setSelectedScripture(null);
    setSelectedChapter(null);
    setSelectedSloka(null);
    setSlokas([]);
    setSelectedChant(chant);
    setChantMedia([]);
    setChantTranslations([]);
    setContentError('');
    setContentLoading(true);
    setPlayerTab('lyrics');
    setAudioLanguage('original');
    setMeaningLanguage(settings.language);
    navigate('chant-detail');
    try {
      const detail = await chantDetails(chant.id);
      setSelectedChant(detail.chant);
      setChantMedia(detail.media);
      setChantTranslations(detail.translations);
    } catch (error) {
      setContentError(error instanceof Error ? error.message : 'Unable to load this Chant.');
    } finally {
      setContentLoading(false);
    }
  }, [navigate, settings.language]);

  useEffect(() => {
    const pending = pendingResume.current;
    if (!pending || playerState.track?.id !== pending.trackId || !playerState.durationSec) return;
    pendingResume.current = null;
    audioManager.seek(pending.seconds >= playerState.durationSec ? 0 : pending.seconds);
  }, [playerState.track?.id, playerState.durationSec]);

  const makeSlokaSavedItem = useCallback((sloka: SlokaMetadata, audioUrl = ''): ChantSavedItem => ({
    key: `sloka:${sloka.verse_id || sloka.id}`,
    scriptureId: selectedScripture?.id,
    chapterId: selectedChapter?.id,
    kind: 'sloka',
    itemId: sloka.id,
    title: selectedScripture?.name || 'Scripture Sloka',
    subtitle: `${selectedChapter?.title || `Chapter ${selectedChapter?.chapter_number ?? ''}`} · Sloka ${sloka.verse_number}`,
    artwork: imageIsAvailable(selectedScripture?.cover_image_url) ? selectedScripture!.cover_image_url : '',
    audioUrl,
    currentSec: 0,
    durationSec: sloka.audio_duration_seconds ?? 0,
    updatedAt: new Date().toISOString(),
  }), [selectedChapter, selectedScripture]);

  const makeChantSavedItem = useCallback((chant: Chant, audioUrl = ''): ChantSavedItem => ({
    key: `chant:${chant.id}`,
    kind: 'chant',
    itemId: chant.id,
    title: chant.title,
    subtitle: chantCategoryName || chant.short_description || 'Chanting',
    artwork: imageIsAvailable(chant.cover_image_url) ? chant.cover_image_url : '',
    audioUrl,
    currentSec: 0,
    durationSec: 0,
    updatedAt: new Date().toISOString(),
  }), [chantCategoryName]);

  const playSloka = useCallback((sloka: SlokaMetadata) => {
    if (!selectedScripture || !selectedChapter || !hasSlokaAudio(slokaAudioSource(sloka), sloka.audio_status)) return;
    if (playerStateRef.current.type === 'chant' && playerStateRef.current.track?.id === sloka.id) { audioManager.togglePlay(); return; }
    const reference = getSlokaAudioReference(slokaAudioSource(sloka));
    if (!reference) return;
    try {
      resolveSlokaAudioUrl(reference);
    } catch (error) {
      setContentError(error instanceof Error ? error.message : 'Sloka audio delivery is unavailable.');
      return;
    }
    let albumData: ReturnType<typeof createSlokaAlbum>;
    try {
      albumData = createSlokaAlbum(selectedScripture, selectedChapter, slokas);
    } catch {
      setContentError('This Sloka audio could not be prepared. Please try again.');
      return;
    }
    if (!albumData) {
      setContentError('No published audio is available for this chapter.');
      return;
    }
    const index = albumData.ids.indexOf(sloka.id);
    if (index < 0 || !albumData.album.tracks?.[index]) return;
    const track = albumData.album.tracks[index];
    try {
      const savedItem = makeSlokaSavedItem(sloka, track.audio_url);
      for (const queuedTrack of albumData.album.tracks ?? []) {
        const queuedSloka = slokas.find(item => item.id === queuedTrack.id);
        if (queuedSloka) trackItems.current.set(queuedTrack.id, makeSlokaSavedItem(queuedSloka, queuedTrack.audio_url));
      }
      setPlayerEntry(savedItem);
      audioManager.setChantVolume(settings.volume);
      audioManager.setAutoPlayNext(settings.autoPlayNext);
      audioManager.setRepeat(settings.repeatSloka);
      audioManager.playChant(albumData.album, index);
    } catch {
      setContentError('This Sloka audio could not be prepared. Please try again.');
    }
  }, [makeSlokaSavedItem, selectedChapter, selectedScripture, settings.autoPlayNext, settings.repeatSloka, settings.volume, slokas]);

  const playChantAudio = useCallback((chant: Chant, media = chosenChantAudio) => {
    const url = media?.public_url?.trim();
    if (!url || !isPublicAudioUrl(url)) {
      setContentError('Audio is unavailable for the selected language.');
      return;
    }
    const trackId = `chant:${chant.id}:${media.id}`;
    const album = {
      id: chant.id,
      title: chant.title,
      artist: chantCategoryName || 'Harived Chanting',
      description: chant.short_description || '',
      cover_url: imageIsAvailable(chant.cover_image_url) ? chant.cover_image_url : '',
      status: 'Public' as const,
      track_count: 1,
      tracks: [{
        id: trackId,
        title: media.title || chant.title,
        artist: chantCategoryName || 'Harived',
        album_id: chant.id,
        language: media.language_code || 'original',
        duration: '',
        is_premium: false,
        audio_url: url,
        cover_url: imageIsAvailable(chant.cover_image_url) ? chant.cover_image_url : undefined,
        status: 'Active' as const,
      }],
    };
    const savedItem = makeChantSavedItem(chant, url);
    trackItems.current.set(trackId, savedItem);
    setPlayerEntry(savedItem);
    audioManager.setChantVolume(settings.volume);
    audioManager.setAutoPlayNext(settings.autoPlayNext);
    audioManager.setRepeat(settings.repeatSloka);
    audioManager.playChant(album, 0);
  }, [chosenChantAudio, chantCategoryName, makeChantSavedItem, settings.autoPlayNext, settings.repeatSloka, settings.volume]);

  const continueReading = useCallback(async () => {
    if (!readingProgress) return;
    const scripture = scriptures.find(item => item.id === readingProgress.scripture_id);
    if (!scripture) {
      setContentError('Your saved scripture is no longer available.');
      return;
    }
    setContentError('');
    setContentLoading(true);
    try {
      const chapterRows = await fetchPublishedChapters(scripture.id);
      const chapter = chapterRows.find(item => item.id === readingProgress.chapter_id);
      if (!chapter) throw new Error('Your saved chapter is no longer available.');
      const slokaRows = await fetchPublishedSlokas(chapter.id);
      const sloka = slokaRows.find(item => item.verse_number === readingProgress.verse_number);
      if (!sloka) throw new Error('Your saved Sloka is no longer available.');
      setSelectedScripture(scripture);
      setSelectedChant(null);
      setChantMedia([]);
      setChantTranslations([]);
      setSelectedChapter(chapter);
      setChapters(chapterRows);
      setSlokas(slokaRows);
      setSelectedSloka(sloka);
      setPlayerTab('lyrics');
      navigate('player');
    } catch (error) {
      setContentError(error instanceof Error ? error.message : 'Your saved Sloka could not be opened.');
    } finally {
      setContentLoading(false);
    }
  }, [navigate, readingProgress, scriptures]);

  const toggleFavourite = useCallback((item: ChantSavedItem) => {
    if (isLibrary && item.kind === 'sloka') {
      onToggleBookmark(item.key.slice('sloka:'.length));
      return;
    }
    const existing = favouritesRef.current.some(saved => saved.key === item.key) ||
      (item.kind === 'sloka' && bookmarks.includes(item.key.slice('sloka:'.length)));
    const next = existing
      ? favouritesRef.current.filter(saved => saved.key !== item.key)
      : [{ ...item, updatedAt: new Date().toISOString() }, ...favouritesRef.current].slice(0, 100);
    saveFavourites(next);
    if (item.kind === 'sloka' && !bookmarks.includes(item.key.slice('sloka:'.length))) {
      if (!existing) onToggleBookmark(item.key.slice('sloka:'.length));
    } else if (item.kind === 'sloka' && existing && bookmarks.includes(item.key.slice('sloka:'.length))) {
      onToggleBookmark(item.key.slice('sloka:'.length));
    }
  }, [bookmarks, onToggleBookmark, saveFavourites, isLibrary]);

  const playSavedItem = useCallback(async (item: ChantSavedItem) => {
    if (!item.audioUrl || !isPublicAudioUrl(item.audioUrl)) {
      setContentError('Audio is not available for this saved item.');
      return;
    }
    const album = {
      id: item.itemId,
      title: item.title,
      artist: 'Harived Chanting',
      description: item.subtitle,
      cover_url: item.artwork,
      status: 'Public' as const,
      track_count: 1,
      tracks: [{
        id: item.kind === 'sloka' ? item.itemId : `chant:${item.itemId}:saved`,
        title: item.subtitle,
        artist: 'Harived',
        album_id: item.itemId,
        language: 'original',
        duration: String(item.durationSec || ''),
        is_premium: false,
        audio_url: item.audioUrl,
        cover_url: item.artwork || undefined,
        status: 'Active' as const,
      }],
    };
    if (item.kind === 'sloka' && item.scriptureId && item.chapterId) {
      try {
        const scripture = scriptures.find(row => row.id === item.scriptureId);
        if (!scripture) throw new Error('This scripture is no longer published.');
        const chapterRows = await fetchPublishedChapters(scripture.id);
        const chapter = chapterRows.find(row => row.id === item.chapterId);
        if (!chapter) throw new Error('This chapter is no longer published.');
        const rows = await fetchPublishedSlokas(chapter.id);
        const sloka = rows.find(row => row.id === item.itemId);
        if (!sloka) throw new Error('This Sloka is no longer published.');
        setSelectedScripture(scripture); setSelectedChapter(chapter); setChapters(chapterRows); setSlokas(rows); setSelectedSloka(sloka); setSelectedChant(null); setPlayerTab('lyrics'); navigate('player');
      } catch (error) { setContentError(error instanceof Error ? error.message : 'Unable to open this saved Sloka.'); return; }
    }
    pendingResume.current = { trackId: album.tracks[0].id, seconds: item.currentSec };
    const savedTrack = item;
    trackItems.current.set(album.tracks[0].id, savedTrack);
    setPlayerEntry(savedTrack);
    audioManager.setChantVolume(settings.volume);
    audioManager.setAutoPlayNext(settings.autoPlayNext);
    audioManager.setRepeat(settings.repeatSloka);
    audioManager.playChant(album, 0);
    if (item.kind === 'sloka') {
      setSelectedChant(null);
      const sloka = slokas.find(row => row.id === item.itemId);
      if (sloka && !item.scriptureId) {
        setSelectedSloka(sloka);
        setPlayerTab('lyrics');
        navigate('player');
      }
    } else {
      const chant = [...listedChants, ...homeChants].find(row => row.id === item.itemId);
      if (chant) {
        setSelectedChant(chant);
        setPlayerTab('lyrics');
        navigate('chant-detail');
        void chantDetails(chant.id).then(detail => {
          setSelectedChant(detail.chant);
          setChantMedia(detail.media);
          setChantTranslations(detail.translations);
        }).catch(error => setContentError(error instanceof Error ? error.message : 'Unable to load this Chant.'));
      }
    }
  }, [homeChants, listedChants, navigate, settings.autoPlayNext, settings.repeatSloka, settings.volume, slokas, scriptures]);

  const updateLanguage = (language: string) => {
    if (!(language in LANGUAGES)) return;
    updateSettings({ language });
    setMeaningLanguage(language);
    onPreferredLanguageChange(language);
  };

  // Parse the selected cached R2 payload with the existing language mapping. This
  // avoids stale translations while chapter previews reload in the background.
  const readerPayload = selectedSloka?.id === rawVerseSlokaId ? rawVerse : null;
  const readerVerse = readerPayload && selectedSloka
    ? parseVersePayload(readerPayload, settings.language, selectedSloka.verse_id || selectedSloka.id) : null;
  const source = readerPayload && typeof readerPayload === 'object' ? readerPayload as Record<string, unknown> : {};
  const slokaContent = {
    slokaId: selectedSloka?.id || '',
    title: `Chapter ${selectedChapter?.chapter_number ?? ''} · Sloka ${selectedSloka?.verse_number ?? ''}`,
    verse: readerVerse, language: settings.language, onLanguageChange: updateLanguage,
    reference: [selectedScripture?.name, selectedChapter && `Chapter ${selectedChapter.chapter_number} · ${selectedChapter.title}`,
      selectedSloka && `Sloka ${selectedSloka.verse_number} · ${selectedSloka.verse_id}`,
      source.source_title, source.source_reference, source.reference].filter((line): line is string => typeof line === 'string' && !!line.trim()),
    learnings: keyLearnings(readerPayload, settings.language), error: rawVerseError,
  };

  const currentAudioMatches = playerState.type === 'chant' && !!playerState.track && (
    selectedChant ? playerState.album?.id === selectedChant.id
      : selectedSloka ? playerState.track.id === selectedSloka.id
        : false
  );
  const currentAudioIsPlaying = currentAudioMatches && playerState.isPlaying;
  const currentAudioAvailable = selectedChant ? !!chosenChantAudio : !!selectedSloka && hasSlokaAudio(slokaAudioSource(selectedSloka), selectedSloka.audio_status);
  const readerIndex = slokas.findIndex(sloka => sloka.id === selectedSloka?.id);
  const moveReaderSloka = (offset: number) => {
    const next = slokas[readerIndex + offset];
    if (!next) return;
    setSelectedSloka(next);
    if (currentAudioMatches && hasSlokaAudio(slokaAudioSource(next), next.audio_status)) playSloka(next);
    else if (currentAudioMatches) audioManager.pause();
  };
  useEffect(() => { document.querySelector('.chant-exp-root')?.scrollTo?.(0, 0); }, [screen, playerTab, practiceChantTab]);

  const sizeValue = settings.textSize === 'small' ? '1.12rem' : settings.textSize === 'large' ? '1.65rem' : '1.38rem';
  const style = { '--chant-reader-size': sizeValue } as CSSProperties;
  const homeHeroArt = homeChants.find(chant => chant.featured && imageIsAvailable(chant.cover_image_url)) ??
    homeChants.find(chant => imageIsAvailable(chant.cover_image_url));

  const savedItemRow = (item: ChantSavedItem, index: number, favourite = false) => {
    const progress = item.durationSec > 0 ? Math.min(100, Math.round(item.currentSec / item.durationSec * 100)) : 0;
    return <article className="chant-exp-saved-row" key={`${item.key}:${index}`}>
      <Artwork url={item.artwork} title={item.title} />
      <div className="chant-exp-saved-copy">
        <strong>{item.title}</strong>
        <span>{item.subtitle}</span>
        <span>{new Date(item.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{item.durationSec > 0 ? ` · ${fmtSec(item.durationSec)}` : ''}</span>
        {!favourite && item.durationSec > 0 && <span>{fmtSec(item.currentSec)} / {fmtSec(item.durationSec)}</span>}
        {!favourite && item.durationSec > 0 && <span className="chant-exp-progress"><i style={{ width: `${progress}%` }} /></span>}
      </div>
      <button type="button" className="chant-exp-icon-button" onClick={() => playSavedItem(item)}
        aria-label={`Play ${item.title}`} disabled={!item.audioUrl}>
        <Play size={18} fill="currentColor" />
      </button>
      {favourite && <button type="button" className="chant-exp-icon-button" onClick={() => toggleFavourite(item)}
        aria-label={`Remove ${item.title} from favourites`}><Heart size={18} fill="currentColor" /></button>}
    </article>;
  };

  return <div className={`chant-exp-root${isLibrary ? ' library-scriptures' : ''}`} data-theme={settings.theme} data-screen={screen} data-player-tab={playerTab}
    data-practice-tab={practiceChantTab} data-practice-chant={selectedPracticeChant ? 'true' : 'false'}
    data-highlight={settings.highlightWhilePlaying && currentAudioIsPlaying} style={style} role={isLibrary ? 'region' : 'dialog'}
    aria-modal={isLibrary ? undefined : !(screen === 'chant-detail' && selectedPracticeChant)} aria-label={isLibrary ? 'Library Scriptures' : 'Chanting'}>
    <div className="chant-exp-shell">
      <Header
        title={screen === 'home' ? 'Chanting' : screen === 'scriptures' ? 'Slokas · Scriptures'
          : screen === 'chapters' ? selectedScripture?.name || 'Scripture'
            : screen === 'slokas' ? `Chapter ${selectedChapter?.chapter_number ?? ''}`
              : screen === 'player' || screen === 'chant-detail' ? selectedPracticeChant?.name || selectedChant?.title || `Chapter ${selectedChapter?.chapter_number ?? ''} · Sloka ${selectedSloka?.verse_number ?? ''}`
                : screen === 'chant-list' ? chantListType === 'stotram' ? 'Stotras' : chantListType === 'mantra' ? 'Chants' : 'Chanting'
                  : screen === 'audio-settings' ? 'Audio & Language'
                    : screen === 'my-chanting' ? 'My Chanting' : 'Chanting Settings'}
        isHome={screen === 'home'}
        closeLabel={isLibrary ? 'Close Scriptures' : 'Close Chanting'}
        onBack={closeOrBack}
        onClose={closeOrBack}
      />

      <main className="chant-exp-content">
        {(homeError || contentError || storageError) && <div role="alert" className="chant-exp-alert">
          <span>{contentError || homeError || storageError}</span>
          {(contentError || homeError) && <button type="button" onClick={() => {
            if (screen === 'scriptures' || screen === 'home') setHomeRetry(value => value + 1);
            else if (screen === 'chapters' && selectedScripture) void openScripture(selectedScripture);
            else if (screen === 'slokas' && selectedChapter) void openChapter(selectedChapter);
            else if (screen === 'chant-list') setChantRetry(value => value + 1);
            else if (screen === 'chant-detail' && selectedPracticeChant) void openPracticeChant(selectedPracticeChant);
            else if (screen === 'chant-detail' && selectedChant) void openChant(selectedChant);
            else setHomeError('');
            setContentError('');
          }}>Retry</button>}
          <button type="button" aria-label="Dismiss message" onClick={() => { setHomeError(''); setContentError(''); setStorageError(null); }}>×</button>
        </div>}

        {screen === 'home' && <>
          <section className="chant-exp-hero chant-exp-hero--ch">
            <div className="chant-exp-hero-ch-bg" aria-hidden="true" />
            <div className="chant-exp-hero-ch-overlay" aria-hidden="true" />
            <div className="chant-exp-hero-ch-text">
              <Flower2 size={30} aria-hidden="true" />
              <h2>Chanting</h2>
              <p className="chant-exp-hero-ch-sub">Slokas · Stotras · Chants · Scriptures</p>
            </div>
            <span className="chant-exp-hero-rule chant-exp-hero-ch-rule" />
          </section>

          <section className="chant-exp-section" aria-label="Chanting categories">
            <div className="chant-exp-category-grid">
              {[
                { label: 'Slokas', icon: BookOpen, action: openScriptureList, detail: 'Scripture verses' },
                { label: 'Stotram', icon: Sparkles, action: () => { onClose(); onNavigateToMusic(); }, detail: 'Devotional hymns' },
                { label: 'Chants', icon: Languages, action: () => openChantList('mantra'), detail: 'Sacred chants' },
                { label: 'Scriptures', icon: ListMusic, action: openScriptureList, detail: 'Browse the library' },
              ].map(card => {
                const Icon = card.icon;
                return <button type="button" key={card.label} className="chant-exp-category-card" onClick={card.action}>
                  <span className="chant-exp-category-icon"><Icon size={21} /></span>
                  <span><strong>{card.label}</strong><small>{card.detail}</small></span>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>;
              })}
            </div>
          </section>

          {continuation && readingProgress && <section className="chant-exp-section">
            <div className="chant-exp-section-heading"><div><span className="chant-exp-eyebrow">YOUR JOURNEY</span><h2>Continue Chanting</h2></div><button type="button" className="chant-exp-text-button" onClick={() => { setMyTab('history'); navigate('my-chanting'); }}>View All</button></div>
            <button type="button" className="chant-exp-continue" onClick={() => void continueReading()}>
              <Artwork url={continuation.scripture.cover_image_url} title={continuation.scripture.name} />
              <span className="chant-exp-continue-copy">
                <strong>{continuation.scripture.name}</strong>
                <small>Chapter {continuation.chapter.chapter_number} · Sloka {readingProgress.verse_number}</small>
                <span className="chant-exp-progress"><i style={{ width: `${Math.min(100, Math.round(readingProgress.verse_number / Math.max(continuation.chapter.sloka_count || 1, 1) * 100))}%` }} /></span>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </section>}

          <section className="chant-exp-section">
            <div className="chant-exp-section-heading"><div><span className="chant-exp-eyebrow">PICK UP WHERE YOU LEFT OFF</span><h2>{continuation ? 'Recently played' : 'Continue Chanting'}</h2></div><button type="button" className="chant-exp-text-button" onClick={() => { setMyTab('history'); navigate('my-chanting'); }}>View all</button></div>
            {historyItems[0] ? savedItemRow(historyItems[0], 0) : <p className="chant-exp-muted">Your played Chanting will appear here on this device.</p>}
          </section>

          {homeChants.some(chant => chant.featured) && <section className="chant-exp-section">
            <div className="chant-exp-section-heading"><div><span className="chant-exp-eyebrow">SELECTED FOR YOU</span><h2>Popular Chantings</h2></div><button type="button" className="chant-exp-text-button" onClick={() => openChantList('')}>View all</button></div>
            {<div className="chant-exp-content-list">{homeChants.filter(chant => chant.featured).slice(0, 4).map(chant =>
                  <button type="button" className="chant-exp-list-card" key={chant.id} onClick={() => void openChant(chant)}>
                    <Artwork url={chant.cover_image_url} title={chant.title} />
                    <span><strong>{chant.title}</strong><small>{chant.short_description || 'Published Chanting'}</small></span>
                    <ChevronRight size={18} />
                  </button>)}</div>}
          </section>}

          <section className="chant-exp-section chant-exp-shortcuts">
            <button type="button" onClick={() => { setMyTab('history'); navigate('my-chanting'); }}><Heart size={18} /> My Chanting</button>
            <button type="button" onClick={() => navigate('settings')}><Settings size={18} /> Settings</button>
          </section>
        </>}

        {screen === 'scriptures' && <>
          {isLibrary && continuation && <button type="button" className="chant-exp-chapter-row" onClick={() => void continueReading()}>
            <BookOpen size={20} /><span><strong>Continue reading</strong><small>{continuation.scripture.name} · Chapter {continuation.chapter.chapter_number} · Sloka {readingProgress?.verse_number}</small></span><ChevronRight size={18} />
          </button>}
          <div className="chant-exp-filter-row">
            <label className="chant-exp-search"><Search size={17} /><input type="search" value={scriptureSearch} onChange={event => setScriptureSearch(event.target.value)} placeholder="Search scriptures" aria-label="Search scriptures" /></label>
          </div>
          <div className="chant-exp-filter-pills" role="group" aria-label="Scripture categories">
            {['all', ...scriptureCategories].map(category => <button type="button" key={category} aria-pressed={scriptureCategory === category} onClick={() => setScriptureCategory(category)}>{category === 'all' ? 'All' : category}</button>)}
          </div>
          {loading && !scriptures.length ? <p role="status" className="chant-exp-muted">Loading published scriptures…</p>
            : visibleScriptures.length
              ? <div className="chant-exp-scripture-grid">{visibleScriptures.map(scripture => {
                const counts = scriptureCounts[scripture.id];
                return <button type="button" className="chant-exp-scripture-card" key={scripture.id} onClick={() => void openScripture(scripture)}>
                  <Artwork url={scripture.cover_image_url} title={scripture.name} />
                  <span className="chant-exp-scripture-copy"><strong>{scripture.name}</strong><small>{scripture.description || 'Published scripture'}</small>
                    {counts && <span>{counts.chapters} chapters · {counts.slokas === null ? 'Sloka count unavailable' : `${counts.slokas} Slokas`}</span>}
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>;
              })}</div>
              : <EmptyState title="No scriptures found" detail={scriptureSearch || scriptureCategory !== 'all' ? 'Try another search or category.' : 'Published scriptures will appear here when available.'} />}
        </>}

        {screen === 'chapters' && <>
          {selectedScripture && <section className="chant-exp-scripture-banner">
            <Artwork url={selectedScripture.cover_image_url} title={selectedScripture.name} />
            <span><strong>{selectedScripture.name}</strong><small>{selectedScripture.description || 'Scripture'}</small></span>
          </section>}
          <div className="chant-exp-tabs" role="tablist" aria-label="Scripture details">
            <button type="button" role="tab" aria-selected={scriptureDetailsTab === 'chapters'} className={scriptureDetailsTab === 'chapters' ? 'is-selected' : ''} onClick={() => setScriptureDetailsTab('chapters')}>Chapters{!contentLoading && ` (${chapters.length})`}</button>
            <button type="button" role="tab" aria-selected={scriptureDetailsTab === 'about'} className={scriptureDetailsTab === 'about' ? 'is-selected' : ''} onClick={() => setScriptureDetailsTab('about')}>About</button>
          </div>
          {scriptureDetailsTab === 'about'
            ? <div className="chant-exp-reading-card"><span className="chant-exp-eyebrow">ABOUT THIS SCRIPTURE</span><p>{selectedScripture?.description || 'No description is available for this scripture.'}</p></div>
            : contentLoading ? <p role="status" className="chant-exp-muted">Loading published chapters…</p>
              : chapters.length ? <div className="chant-exp-content-list">{chapters.map(chapter =>
                <button type="button" className="chant-exp-chapter-row" key={chapter.id} onClick={() => void openChapter(chapter)}>
                  <span className="chant-exp-number">{chapter.chapter_number}</span>
                  <span><strong>{chapter.title}</strong>{chapter.subtitle && <small>{chapter.subtitle}</small>}<small>{chapter.sloka_count === null || chapter.sloka_count === undefined ? 'Sloka count unavailable' : `${chapter.sloka_count} Slokas`}</small></span>
                  <ChevronRight size={18} />
                </button>)}</div>
                : <EmptyState title="No published chapters" detail="Published chapters will appear here when available." />}
        </>}

        {screen === 'slokas' && <>
          <section className="chant-exp-chapter-summary">
            <span className="chant-exp-eyebrow">{selectedScripture?.name || 'SCRIPTURE'} · CHAPTER {selectedChapter?.chapter_number}</span>
            <h2>{selectedChapter?.title || 'Slokas'}</h2>
            {selectedChapter?.description && <p>{selectedChapter.description}</p>}
            <span>{slokas.length} published Slokas</span>
          </section>
          {contentLoading ? <p role="status" className="chant-exp-muted">Loading published Slokas…</p>
            : slokas.length ? <div className="chant-exp-content-list">{slokas.map(sloka => {
              const verse = getVerseRecord(sloka);
              const availableAudio = hasSlokaAudio(slokaAudioSource(sloka), sloka.audio_status);
              const isPlaying = playerState.type === 'chant' && playerState.track?.id === sloka.id && currentAudioIsPlaying;
              return <article className="chant-exp-sloka-row" key={sloka.id}>
                <button type="button" className="chant-exp-sloka-copy" onClick={() => openSloka(sloka)}>
                  <span className="chant-exp-number">{sloka.verse_number}</span>
                  <span><strong>Sloka {sloka.verse_number}</strong>
                    <small className="chant-exp-sanskrit-preview">{verse?.sanskrit || 'Sanskrit text is unavailable.'}</small>
                    {availableAudio && sloka.audio_duration_seconds && <small>{fmtSec(sloka.audio_duration_seconds)}</small>}
                  </span>
                </button>
                {availableAudio && <button type="button" className="chant-exp-icon-button" aria-label={`${isPlaying ? 'Pause' : 'Play'} Sloka ${sloka.verse_number}`}
                  onClick={() => { setSelectedChant(null); setSelectedSloka(sloka); setPlayerTab('lyrics'); navigate('player'); playSloka(sloka); }}>
                  {isPlaying ? <Pause size={18} /> : <Play size={18} fill="currentColor" />}
                </button>}
              </article>;
            })}</div> : <EmptyState title="No published Slokas" detail="Slokas for this chapter will appear here when available." />}
          {verseLoading && slokas.length > 0 && <p role="status" className="chant-exp-muted">Loading Sanskrit previews…</p>}
        </>}

        {screen === 'chant-detail' && selectedPracticeChant && <>
          {contentLoading ? <p role="status" className="chant-exp-muted">Loading Chant details…</p> : (() => {
            const content = practiceChantContent(selectedPracticeChant, settings.language);
            const meaningContent = practiceChantMeaningContent(selectedPracticeChant, practiceMeaningLanguage);
            const counter = practiceChantCounter(selectedPracticeChant);
            const target = getPracticeTarget(selectedPracticeChant);
            const media = practiceChantMedia(selectedPracticeChant);
            const panelId = `practice-chant-${selectedPracticeChant.id}-panel`;
            return <div className="chant-exp-chant-detail">
              <section className="chant-exp-chant-hero">
                <Artwork url={practiceChantArtwork(selectedPracticeChant)} title={selectedPracticeChant.name} />
                <div className="chant-exp-chant-hero-shade" aria-hidden="true" />
                <div className="chant-exp-chant-hero-copy">
                  <span className="chant-exp-eyebrow">{selectedPracticeChant.is_featured ? 'FEATURED CHANT' : 'SACRED CHANT'}</span>
                  <h2>{selectedPracticeChant.name}</h2>
                  {selectedPracticeChant.subtitle && <p>{selectedPracticeChant.subtitle}</p>}
                  <div className="chant-exp-chant-badges">
                    {selectedPracticeChant.duration_minutes !== null && <span>{selectedPracticeChant.duration_minutes} min</span>}
                    {selectedPracticeChant.difficulty && <span>{selectedPracticeChant.difficulty}</span>}
                    {target && <span>{target.value} {target.unit}</span>}
                  </div>
                </div>
              </section>

              <div id={panelId} role="tabpanel" aria-labelledby={`practice-chant-${practiceChantTab}-tab`}
                className="chant-exp-chant-panel">
                {practiceChantTab === 'chant' && <>
                  {content.mantraName && <p className="chant-exp-chant-mantra-name">{content.mantraName}</p>}
                  <section className="chant-exp-chant-original" aria-label="Original Chant">
                    <span className="chant-exp-eyebrow">ORIGINAL CHANT</span>
                    <p className="chant-exp-lyrics" lang="sa">{content.originalText || 'Original Chant text is unavailable.'}</p>
                  </section>
                  {content.transliteration && <section className="chant-exp-chant-transliteration">
                    <span className="chant-exp-eyebrow">TRANSLITERATION</span>
                    <p>{content.transliteration}</p>
                  </section>}
                  {media.length > 0
                    ? <section className="chant-exp-session-audio" aria-label="Chant audio">
                      <h3>Listen to this Chant</h3>
                      {media.map(item => <div key={item.url}>
                        <p>{item.label}</p>
                        <audio controls preload="none" src={item.url}>
                          <a href={item.url}>Play {item.label.toLowerCase()}</a>
                        </audio>
                      </div>)}
                    </section>
                    : <p className="chant-exp-muted">Audio is unavailable for this Chant.</p>}
                  {counter.enabled && <section className="chant-exp-session-repetitions" aria-label="Repetition counter">
                    {counter.instructions && <p className="chant-exp-session-instructions">{counter.instructions}</p>}
                    <JapaMalaVisualization count={practiceRepetitionCount} target={counter.target ?? 108} active={practiceStarted} />
                    <p className="chant-exp-session-count-label">Completed repetitions</p>
                    <p className="chant-exp-session-count">{practiceRepetitionCount}{counter.target ? ` / ${counter.target}` : ''}</p>
                    {counter.malaEnabled && <p className="chant-exp-session-target">
                      {Math.floor(practiceRepetitionCount / 108)} malas · {practiceRepetitionCount % 108} repetitions
                    </p>}
                    {!practiceStarted
                      ? <button type="button" onClick={() => setPracticeStarted(true)}>Begin chanting</button>
                      : <button type="button" aria-label="Mark one repetition"
                        onClick={() => setPracticeRepetitionCount(count => count + 1)}>Mark Repetition</button>}
                  </section>}
                </>}

                {practiceChantTab === 'meaning' && <>
                  <label className="chant-exp-meaning-language">
                    <span>Meaning language</span>
                    <select aria-label="Meaning language" value={practiceMeaningLanguage}
                      onChange={event => {
                        const language = normalizePracticeMeaningLanguage(event.currentTarget.value);
                        if (language) setPracticeMeaningLanguage(language);
                      }}>
                      {Object.entries(PRACTICE_CHANT_MEANING_LANGUAGES).map(([language, label]) =>
                        <option key={language} value={language}>{label}</option>)}
                    </select>
                  </label>
                  <div className="chant-exp-meaning-copy" key={practiceMeaningLanguage}>
                    <section className="chant-exp-reading-card chant-exp-chant-reading">
                      <h3><Flower2 size={19} /> Meaning</h3>
                      <p>{meaningContent.meaning || 'Meaning is not available in this language yet.'}</p>
                    </section>
                    {meaningContent.instructions && <section className="chant-exp-reading-card">
                      <h3><ScrollText size={19} /> Chanting Instructions</h3>
                      <p>{meaningContent.instructions}</p>
                    </section>}
                  </div>
                </>}

                {practiceChantTab === 'details' && <>
                  {selectedPracticeChant.description && <section className="chant-exp-reading-card">
                    <h3><BookOpen size={19} /> About this Chant</h3>
                    <p>{selectedPracticeChant.description}</p>
                  </section>}
                  {content.instructions && <section className="chant-exp-reading-card">
                    <h3><ScrollText size={19} /> Instructions</h3>
                    <p>{content.instructions}</p>
                  </section>}
                  {(selectedPracticeChant.difficulty || selectedPracticeChant.duration_minutes !== null || selectedPracticeChant.time_of_day ||
                    target || typeof selectedPracticeChant.category_config.count_preset === 'number') && <section className="chant-exp-reading-card">
                    <h3>Practice details</h3>
                    <dl className="chant-exp-chant-detail-list">
                      {selectedPracticeChant.difficulty && <div><dt>Difficulty</dt><dd>{selectedPracticeChant.difficulty}</dd></div>}
                      {selectedPracticeChant.duration_minutes !== null && <div><dt>Recommended duration</dt><dd>{selectedPracticeChant.duration_minutes} minutes</dd></div>}
                      {target && <div><dt>Repetition target</dt><dd>{target.value} {target.unit}</dd></div>}
                      {typeof selectedPracticeChant.category_config.count_preset === 'number' && <div><dt>Default repetition count</dt><dd>{selectedPracticeChant.category_config.count_preset}</dd></div>}
                      {selectedPracticeChant.time_of_day && <div><dt>Suggested time</dt><dd>{selectedPracticeChant.time_of_day.replace(/_/g, ' ')}</dd></div>}
                    </dl>
                  </section>}
                  {content.counterInstructions && <section className="chant-exp-reading-card">
                    <h3>Repetition guidance</h3>
                    <p>{content.counterInstructions}</p>
                  </section>}
                  {selectedPracticeChant.benefits.length > 0 && <section className="chant-exp-reading-card">
                    <h3><Sparkles size={19} /> Benefits</h3>
                    <ul>{selectedPracticeChant.benefits.map((benefit, index) => <li key={`${index}:${benefit}`}>{benefit}</li>)}</ul>
                  </section>}
                  {selectedPracticeChant.tags.length > 0 && <section className="chant-exp-reading-card">
                    <h3>Tags</h3>
                    <div className="chant-exp-chant-tags">{selectedPracticeChant.tags.map((tag, index) => <span key={`${index}:${tag}`}>{tag}</span>)}</div>
                  </section>}
                </>}
              </div>

              <nav className="chant-exp-tabs chant-exp-detail-tabs" role="tablist" aria-label="Chant information">
                {([
                  { id: 'chant', label: 'Chant', Icon: BookOpen },
                  { id: 'meaning', label: 'Meaning', Icon: Flower2 },
                  { id: 'details', label: 'Details', Icon: ScrollText },
                ] as const).map(({ id, label, Icon }) => <button type="button" role="tab" key={id}
                  id={`practice-chant-${id}-tab`} aria-controls={panelId} aria-selected={practiceChantTab === id}
                  className={practiceChantTab === id ? 'is-selected' : ''} onClick={() => setPracticeChantTab(id)}>
                  <Icon size={18} /><span>{label}</span>
                </button>)}
              </nav>
            </div>;
          })()}
        </>}

        {(screen === 'player' || (screen === 'chant-detail' && !selectedPracticeChant)) && <>
          <section className="chant-exp-player-art">
            <Artwork url={selectedChant?.cover_image_url || selectedScripture?.cover_image_url}
              title={selectedChant?.title || selectedScripture?.name || 'Chanting'} />
            <span className="chant-exp-eyebrow">{selectedChant ? chantCategoryName || 'CHANTING' : selectedScripture?.name || 'SCRIPTURE'}</span>
            <h2>{selectedChant?.title || selectedScripture?.name || 'Sloka'}</h2>
            <p>{selectedChant?.short_description || (selectedChapter && selectedSloka
              ? `Chapter ${selectedChapter.chapter_number} · Sloka ${selectedSloka.verse_number}`
              : selectedScripture?.name || '')}</p>
            <button type="button" className="chant-exp-icon-button chant-exp-favourite"
              aria-label={selectedChant ? (isChantFavourite ? 'Remove from favourites' : 'Add to favourites') : (isSlokaFavourite ? 'Remove from favourites' : 'Add to favourites')}
              aria-pressed={selectedChant ? isChantFavourite : isSlokaFavourite}
              onClick={() => {
                if (selectedChant) toggleFavourite(makeChantSavedItem(selectedChant, chosenChantAudio?.public_url || ''));
                else if (selectedSloka) {
                  const reference = getSlokaAudioReference(slokaAudioSource(selectedSloka));
                  let audioUrl = '';
                  if (reference) {
                    try { audioUrl = resolveSlokaAudioUrl(reference); } catch { audioUrl = ''; }
                  }
                  toggleFavourite(makeSlokaSavedItem(selectedSloka, audioUrl));
                }
              }}><Heart size={20} fill={(selectedChant ? isChantFavourite : isSlokaFavourite) ? 'currentColor' : 'none'} /></button>
          </section>

          {selectedSloka && !selectedChant ? <>
            <SlokaLanguageSelector {...slokaContent} />
            <SlokaContentMenu section={slokaSection} onSectionChange={setSlokaSection} />
            <section id="sloka-reader-content" className="chant-exp-reading-card sloka-reader-content" role="tabpanel" aria-labelledby={`sloka-tab-${slokaSection}`} tabIndex={0}>
              <SlokaContent {...slokaContent} section={slokaSection} />
            </section>
          </> : <>
          {playerTab === 'lyrics' && <section className="chant-exp-reading-card" aria-label="Lyrics">
            {selectedChant
              ? <>
                <p className="chant-exp-lyrics" lang="sa">{selectedChant.original_text || 'Original text is not available.'}</p>
                {settings.showTransliteration && selectedChant.transliteration && <p className="chant-exp-transliteration">{selectedChant.transliteration}</p>}
                {settings.showMeaning && selectedTranslation?.meaning && <p className="chant-exp-meaning">{selectedTranslation.meaning}</p>}
              </>
              : <>
                {settings.script === 'transliteration' && currentVerse?.transliteration
                  ? <p className="chant-exp-lyrics chant-exp-transliteration">{currentVerse.transliteration}</p>
                  : <p className="chant-exp-lyrics" lang="sa">{currentVerse?.sanskrit || 'Sanskrit text is not available.'}</p>}
                {settings.showTransliteration && settings.script !== 'transliteration' && currentVerse?.transliteration && <p className="chant-exp-transliteration">{currentVerse.transliteration}</p>}
                {settings.showTranslation && currentVerse?.translation && <p className="chant-exp-meaning">{currentVerse.translation}</p>}
                {settings.showMeaning && currentVerse?.meaning && currentVerse.meaning !== currentVerse.translation && <p className="chant-exp-meaning">{currentVerse.meaning}</p>}
              </>}
            {rawVerseError && <p role="status" className="chant-exp-muted">{rawVerseError}</p>}
            {selectedSloka && !rawVerse && !rawVerseError && <p role="status" className="chant-exp-muted">Loading Sloka text…</p>}
          </section>}

          {playerTab === 'meaning' && <><section className="chant-exp-reading-card">
            <label className="chant-exp-language-select"><Languages size={17} /><span>Meaning language</span>
              <select value={meaningLanguage} onChange={event => updateLanguage(event.target.value)}>
                {Object.entries(LANGUAGES).map(([code, label]) => <option value={code} key={code}>{label}</option>)}
              </select>
            </label>
            <h3><BookOpen size={19} /> Meaning</h3>
            <p>{selectedChant ? selectedTranslation?.meaning || 'Meaning is not available in this language.' : currentVerse?.meaning || currentVerse?.translation || 'Meaning is not available in this language.'}</p>
          </section><section className="chant-exp-reading-card">
            <h3><BookOpen size={19} /> Explanation</h3>
            <p>{selectedChant ? selectedTranslation?.explanation || 'Explanation is not available in this language.' : currentVerse?.explanation || 'Explanation is not available in this language.'}</p>
            {selectedChant && selectedTranslation?.life_context && <>
              <span className="chant-exp-eyebrow">LIFE CONTEXT</span><p>{selectedTranslation.life_context}</p>
            </>}
            {!selectedChant && selectedSloka && currentVerse?.translation &&
              <TranslationAudioControl slokaId={selectedSloka.id} language={meaningLanguage} translation={currentVerse.translation} />}
          </section></>}

          {playerTab === 'reference' && <><section className="chant-exp-reading-card">
            <h3><ScrollText size={19} /> Reference</h3>
            {selectedChant
              ? <>
                <p>{selectedChant.source_title || 'No source title is available.'}</p>
                {selectedChant.source_reference && <p>{selectedChant.source_reference}</p>}
              </>
              : <>
                <p>{selectedScripture?.name || 'Scripture information unavailable'}</p>
                <p>{selectedChapter ? `Chapter ${selectedChapter.chapter_number} · ${selectedChapter.title}` : 'Chapter information unavailable'}</p>
                <p>{selectedSloka ? `Sloka ${selectedSloka.verse_number} · ${selectedSloka.verse_id}` : 'Sloka information unavailable'}</p>

              </>}
            </section>{selectedSloka && keyLearnings(rawVerse, settings.language).length > 0 && <section className="chant-exp-reading-card"><h3><Sparkles size={19} /> Key Learnings</h3>
            <ul>{keyLearnings(rawVerse, settings.language).map((learning, index) => <li key={`${index}:${learning}`}>{learning}</li>)}</ul>
          </section>}
          {selectedChapter && selectedSloka && <section className="chant-exp-reading-card chant-exp-related">
            <h3><BookOpen size={19} /> Related Slokas</h3>
            {slokas.filter(item => Math.abs(item.verse_number - selectedSloka.verse_number) === 1).map(item =>
              <button type="button" key={item.id} onClick={() => openSloka(item)}>
                <span className="chant-exp-number">{item.verse_number}</span>
                <span><strong>Sloka {item.verse_number}</strong><small>{getVerseRecord(item)?.sanskrit || 'Sanskrit text is unavailable.'}</small></span>
                <Play size={18} fill="currentColor" />
              </button>)}
            {!slokas.some(item => Math.abs(item.verse_number - selectedSloka.verse_number) === 1) && <p className="chant-exp-muted">No adjacent published Slokas are available.</p>}
          </section>}</>}

          </>}

          <section className="chant-exp-player-controls" aria-label="Audio player">
            <div className="chant-exp-player-track">
              <span>{playerState.track?.id === selectedSloka?.id || playerState.track?.id?.startsWith(`chant:${selectedChant?.id}:`)
                ? playerState.track.title
                : selectedChant ? chosenChantAudio?.title || 'Audio unavailable' : 'Original Sloka audio'}</span>
              {playerState.type === 'chant' && playerState.error && <small role="alert">{playerState.error}</small>}
            </div>
            <input aria-label="Audio progress" type="range" min="0" max={currentAudioMatches ? playerState.durationSec || 0 : 0}
              value={currentAudioMatches ? Math.min(playerState.currentSec, playerState.durationSec || 0) : 0}
              disabled={!currentAudioMatches || !playerState.durationSec}
              onChange={event => audioManager.seek(Number(event.target.value))} />
            <div className="chant-exp-time"><span>{fmtSec(currentAudioMatches ? playerState.currentSec : 0)}</span><span>{fmtSec(currentAudioMatches ? playerState.durationSec : selectedSloka?.audio_duration_seconds || 0)}</span></div>
            <div className="chant-exp-controls">
              <button type="button" aria-label="Shuffle" disabled={!currentAudioMatches} aria-pressed={playerState.isShuffle} onClick={audioManager.toggleShuffle}><Shuffle size={18} /></button>
              <button type="button" aria-label="Previous Sloka" disabled={selectedSloka ? readerIndex <= 0 : !currentAudioMatches} onClick={() => selectedSloka ? moveReaderSloka(-1) : audioManager.prev()}><SkipBack size={20} /></button>
              <button type="button" className="chant-exp-play-button" aria-label={currentAudioIsPlaying ? 'Pause' : 'Play'} disabled={!currentAudioAvailable}
                onClick={() => {
                  if (currentAudioMatches) audioManager.togglePlay();
                  else if (selectedChant) playChantAudio(selectedChant);
                  else if (selectedSloka) playSloka(selectedSloka);
                }}>
                {currentAudioIsPlaying ? <Pause size={23} fill="currentColor" /> : <Play size={23} fill="currentColor" />}
              </button>
              <button type="button" aria-label="Next Sloka" disabled={selectedSloka ? readerIndex < 0 || readerIndex >= slokas.length - 1 : !currentAudioMatches} onClick={() => selectedSloka ? moveReaderSloka(1) : audioManager.next()}><SkipForward size={20} /></button>
              <button type="button" aria-label="Repeat Sloka" disabled={!currentAudioMatches} aria-pressed={playerState.isRepeat} onClick={() => {
                const repeatSloka = !playerState.isRepeat;
                audioManager.setRepeat(repeatSloka);
                updateSettings({ repeatSloka });
              }}><Repeat2 size={18} /></button>
            </div>
            <div className="chant-exp-player-actions">
              <button type="button" onClick={() => navigate('audio-settings')}><SlidersHorizontal size={16} /> Audio & Language</button>
              {selectedChant && <label><Languages size={15} /><select aria-label="Audio language" value={audioLanguage} onChange={event => {
                setAudioLanguage(event.target.value);
                const media = audioTracks.find(item => (item.language_code || 'original') === event.target.value);
                if (media) playChantAudio(selectedChant, media);
              }}>{availableChantLanguages.map(language => <option key={language} value={language}>{language === 'original' ? 'Original' : LANGUAGES[language] || language.toUpperCase()}</option>)}</select></label>}
            </div>
          </section>
          {!selectedSloka && <nav className="chant-exp-tabs chant-exp-player-tabs" role="tablist" aria-label="Player content">
            {([{id:'lyrics', label:'Lyrics', Icon:BookOpen}, {id:'meaning', label:'Meaning', Icon:Flower2}, {id:'reference', label:'Reference', Icon:ScrollText}] as const).map(({id,label,Icon}) => <button type="button" role="tab" key={id} aria-selected={playerTab === id} className={playerTab === id ? 'is-selected' : ''} onClick={() => setPlayerTab(id)}><Icon size={18}/><span>{label}</span></button>)}
          </nav>}
        </>}

        {screen === 'chant-list' && <>
          <div className="chant-exp-filter-row">
            <label className="chant-exp-search"><Search size={17} /><input type="search" value={chantSearch} onChange={event => { setChantSearch(event.target.value); setChantPage(0); }} placeholder={`Search ${chantListType === 'stotram' ? 'Stotras' : chantListType === 'mantra' ? 'Chants' : 'Chanting'}`} aria-label="Search Chanting" /></label>
            {chantListType !== 'mantra' && <label className="sr-only" htmlFor="chant-category">Filter by category</label>}
            {chantListType !== 'mantra' && <select id="chant-category" value={chantCategory} onChange={event => { setChantCategory(event.target.value); setChantPage(0); }}>
              <option value="">All categories</option>
              {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>}
          </div>
          {contentLoading ? <p role="status" className="chant-exp-muted">Loading published content…</p>
            : contentError ? null
            : chantListType === 'mantra' ? (filterChantPractices(listedPracticeChants, chantSearch, 'mantra').length
              ? <div className="chant-exp-content-list">{filterChantPractices(listedPracticeChants, chantSearch, 'mantra').map(practice =>
                <button type="button" className="chant-exp-list-card" key={practice.id} onClick={() => void openPracticeChant(practice)}>
                  <Artwork url={practiceChantArtwork(practice)} title={practice.name} />
                  <span><strong>{practice.name}</strong>{(practice.subtitle || practice.description) && <small>{practice.subtitle || practice.description}</small>}<small>{[practice.duration_minutes ? `${practice.duration_minutes} min` : null, practice.difficulty].filter(Boolean).join(' · ')}</small>{practice.is_featured && <small className="chant-exp-eyebrow">Featured</small>}</span>
                  <ChevronRight size={18} />
                </button>)}</div>
              : <EmptyState title="No published Chants found" detail={chantSearch ? 'Try another search.' : 'Activate an unarchived Mantra practice in Sadhana Practice Management to show it here.'} />)
            : listedChants.length ? <div className="chant-exp-content-list">{listedChants.map(chant =>
              <button type="button" className="chant-exp-list-card" key={chant.id} onClick={() => void openChant(chant)}>
                <Artwork url={chant.cover_image_url} title={chant.title} />
                <span><strong>{chant.title}</strong><small>{categories.find(category => category.id === chant.category_id)?.name || chant.short_description || 'Published Chanting'}</small></span>
                <ChevronRight size={18} />
              </button>)}</div>
              : <EmptyState title={`No published ${chantListType === 'stotram' ? 'Stotras' : chantListType === 'mantra' ? 'Chants' : 'Chanting'} found`} detail="Try another search or check back when more content is published." />}
          <div className="chant-exp-pagination">
            <button type="button" disabled={chantPage === 0 || contentLoading} onClick={() => setChantPage(page => Math.max(0, page - 1))}>Previous</button>
            <span>Page {chantPage + 1}</span>
            <button type="button" disabled={listedChants.length < 24 || contentLoading} onClick={() => setChantPage(page => page + 1)}>Next</button>
          </div>
        </>}

        {screen === 'audio-settings' && <>
          <section className="chant-exp-settings-card">
            <span className="chant-exp-eyebrow">AVAILABLE AUDIO</span>
            {selectedChant
              ? availableChantLanguages.length
                ? availableChantLanguages.map(language => <button type="button" key={language} className="chant-exp-language-row"
                    aria-pressed={audioLanguage === language} onClick={() => {
                      setAudioLanguage(language);
                      const media = audioTracks.find(item => (item.language_code || 'original') === language);
                      if (media) playChantAudio(selectedChant, media);
                    }}>
                    <span><strong>{language === 'original' ? 'Original' : LANGUAGES[language] || language.toUpperCase()}</strong><small>{audioTracks.find(item => (item.language_code || 'original') === language)?.title || 'Published audio'}</small></span>
                    <span className="chant-exp-availability"><Check size={15} /> Available</span>
                  </button>)
                : <p className="chant-exp-muted">No published audio is available for this Chant.</p>
              : <>
                <button type="button" className="chant-exp-language-row" disabled={!selectedSloka || !hasSlokaAudio(slokaAudioSource(selectedSloka), selectedSloka.audio_status)}
                  aria-pressed={audioLanguage === 'original'} onClick={() => { setAudioLanguage('original'); if (selectedSloka) playSloka(selectedSloka); }}>
                  <span><strong>Original Sanskrit</strong><small>Recorded Sloka audio</small></span>
                  <span className="chant-exp-availability">{selectedSloka && hasSlokaAudio(slokaAudioSource(selectedSloka), selectedSloka.audio_status) ? <><Check size={15} /> Available</> : 'Unavailable'}</span>
                </button>
                {Object.entries(LANGUAGES).map(([language, label]) => {
                  const rawTranslation = languageData(rawVerse, language).translation;
                  const text = typeof rawTranslation === 'string' ? rawTranslation : '';
                  const translationExists = availableSlokaLanguages.includes(language) && !!text;
                  return <div className="chant-exp-language-row" key={language}>
                    <label className="chant-exp-radio-label"><span>{label}</span><input type="radio" name="chant-audio-language" aria-label={label} checked={audioLanguage === language} disabled={!translationExists} onChange={() => { audioManager.pause(); setAudioLanguage(language); updateLanguage(language); }} /></label>
                    {audioLanguage === language && translationExists && selectedSloka
                      ? <TranslationAudioControl slokaId={selectedSloka.id} language={language} translation={text} />
                      : <span className="chant-exp-unavailable">Unavailable</span>}
                  </div>;
                })}
              </>}
          </section>
          <section className="chant-exp-settings-card">
            <span className="chant-exp-eyebrow">PLAYBACK OPTIONS</span>
            <ToggleRow label="Auto Play Next" detail="Continue to the next published audio item." checked={settings.autoPlayNext}
              onChange={() => updateSettings({ autoPlayNext: !settings.autoPlayNext })} />
            <ToggleRow label="Repeat Sloka" detail="Repeat the current audio item." checked={settings.repeatSloka}
              onChange={() => updateSettings({ repeatSloka: !settings.repeatSloka })} />
            <ToggleRow label="Highlight While Playing" detail="Highlight the current verse while its recording plays." checked={settings.highlightWhilePlaying}
              onChange={() => updateSettings({ highlightWhilePlaying: !settings.highlightWhilePlaying })} />
          </section>
        </>}

        {screen === 'my-chanting' && <>
          <div className="chant-exp-tabs" role="tablist" aria-label="My Chanting">
            {(['history', 'favourites', 'downloads'] as const).map(tab => <button type="button" role="tab" key={tab}
              aria-selected={myTab === tab} className={myTab === tab ? 'is-selected' : ''}
              onClick={() => setMyTab(tab)}>{tab === 'history' ? 'History' : tab === 'favourites' ? 'Favourites' : 'Downloads'}</button>)}
          </div>
          {myTab === 'history'
            ? historyItems.length ? <div className="chant-exp-content-list">{historyItems.map((item, index) => savedItemRow(item, index))}</div>
              : <EmptyState title="No listening history yet" detail="Chanting played on this device will appear here." />
            : myTab === 'favourites'
              ? favouriteItems.length || bookmarks.length
                ? <div className="chant-exp-content-list">
                  {favouriteItems.map((item, index) => savedItemRow(item, index, true))}
                  {bookmarks.filter(id => !favouriteItems.some(item => item.kind === 'sloka' && item.key === `sloka:${id}`)).map(id =>
                    <article className="chant-exp-saved-row" key={`bookmark:${id}`}>
                      <div className="chant-exp-number"><Heart size={17} /></div>
                      <div className="chant-exp-saved-copy"><strong>Saved scripture Sloka</strong><span>{id}</span></div>
                    </article>)}
                </div>
                : <EmptyState title="No favourites yet" detail="Save a Sloka or Chant with the heart button to find it here." />
              : <EmptyState title="Downloads are unavailable" detail="Offline downloads are not supported by the current media service. Audio will play when available online." />}
        </>}

        {screen === 'settings' && <>
          <section className="chant-exp-settings-card">
            <span className="chant-exp-eyebrow">DISPLAY</span>
            <div className="chant-exp-setting-control"><span>Text size</span><div className="chant-exp-choice-row">
              {(['small', 'medium', 'large'] as const).map(size => <button type="button" key={size} className={settings.textSize === size ? 'is-selected' : ''} onClick={() => updateSettings({ textSize: size })} aria-label={`Text size ${size}`}>{size === 'small' ? 'A-' : size === 'large' ? 'A+' : 'A'}</button>)}
            </div></div>
            <div className="chant-exp-setting-control"><span>Script selection</span><div className="chant-exp-choice-row">
              <button type="button" className={settings.script === 'devanagari' ? 'is-selected' : ''} onClick={() => updateSettings({ script: 'devanagari' })}>Devanagari</button>
              <button type="button" className={settings.script === 'transliteration' ? 'is-selected' : ''} onClick={() => updateSettings({ script: 'transliteration' })}>Roman</button>
            </div></div>
            <div className="chant-exp-setting-control"><span>Theme</span><div className="chant-exp-choice-row">
              <button type="button" className={settings.theme === 'temple-gold' ? 'is-selected' : ''} onClick={() => updateSettings({ theme: 'temple-gold' })}>Temple Gold</button>
              <button type="button" className={settings.theme === 'midnight' ? 'is-selected' : ''} onClick={() => updateSettings({ theme: 'midnight' })}>Midnight</button>
            </div></div>
          </section><section className="chant-exp-settings-card"><h3>Audio</h3>
            <label className="chant-exp-volume"><span>Chanting volume</span><input type="range" min="0" max="1" step="0.05" value={settings.volume} onChange={event => updateSettings({ volume: Number(event.target.value) })} /></label>
          </section>
          <section className="chant-exp-settings-card">
            <span className="chant-exp-eyebrow">AUDIO & CONTENT</span>
            <ToggleRow label="Show Translation" checked={settings.showTranslation} onChange={() => updateSettings({ showTranslation: !settings.showTranslation })} />
            <ToggleRow label="Show Transliteration" checked={settings.showTransliteration} onChange={() => updateSettings({ showTransliteration: !settings.showTransliteration })} />
            <ToggleRow label="Show Meaning" checked={settings.showMeaning} onChange={() => updateSettings({ showMeaning: !settings.showMeaning })} />
            <ToggleRow label="Auto Play Next" checked={settings.autoPlayNext} onChange={() => updateSettings({ autoPlayNext: !settings.autoPlayNext })} />
            <ToggleRow label="Repeat Sloka" checked={settings.repeatSloka} onChange={() => updateSettings({ repeatSloka: !settings.repeatSloka })} />
            <div className="chant-exp-setting-control"><span>Meaning language</span><select value={settings.language} onChange={event => updateLanguage(event.target.value)}>
              {Object.entries(LANGUAGES).map(([language, label]) => <option key={language} value={language}>{label}</option>)}
            </select></div>
            <p className="chant-exp-muted">Preferences are saved on this device for your signed-in account.</p>
          </section>
        </>}

        {contentLoading && (screen === 'chant-detail' || screen === 'player') && <p role="status" className="chant-exp-muted">Loading content…</p>}
      </main>
    </div>
  </div>;
}
