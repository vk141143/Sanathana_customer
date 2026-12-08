import { supabase } from './supabase';
import { normalizeSlokaMetadata } from './slokaMetadata';
import type { SlokaMetadata } from './slokaMetadata';

export { normalizeSlokaMetadata } from './slokaMetadata';
export type { SlokaMetadata } from './slokaMetadata';

export const FALLBACK_SCRIPTURE_IMAGE =
  'https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=600&q=80';

export interface PublishedScripture {
  id: string;
  name: string;
  description: string;
  cover_image_url: string;
  category?: string;
  status?: string;
  image?: string;
}

export interface PublishedChapter {
  id: string;
  scripture_id: string;
  chapter_number: number;
  title: string;
  subtitle?: string;
  description?: string;
  image_url?: string;
  sloka_count?: number;
  number?: number;
  totalVerses?: number;
  image?: string;
  status?: string;
}

export interface PublishedScriptureCounts {
  chapters: number;
  slokas: number | null;
}

export interface DynamicVerse {
  id: string;
  chapterNumber: number;
  verseNumber: number;
  sanskrit: string;
  transliteration: string;
  translation: string;
  explanation: string;
  meaning?: string;
  example?: string;
}

const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  te: 'తెలుగు',
  hi: 'हिन्दी',
  kn: 'ಕನ್ನಡ',
  ml: 'മലയാളം',
  ta: 'தமிழ்',
  sa: 'संस्कृत',
};

const normalizeString = (value: unknown, fallback = ''): string => {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
};

const normalizeLanguageCode = (value: unknown): string => {
  const raw = normalizeString(value, '').trim().toLowerCase();
  return raw.replace(/[^a-z]/g, '');
};

const parseLanguageList = (value: unknown): string[] => {
  if (!value) return [];

  if (Array.isArray(value)) {
    return value
      .map(item => normalizeLanguageCode(item))
      .filter(Boolean)
      .filter((item, index, arr) => arr.indexOf(item) === index);
  }

  if (typeof value === 'object') {
    return Object.keys(value)
      .map(key => normalizeLanguageCode(key))
      .filter(Boolean)
      .filter((item, index, arr) => arr.indexOf(item) === index);
  }

  const text = normalizeString(value, '');
  return text
    .split(/[\s,|]+/)
    .map(item => normalizeLanguageCode(item))
    .filter(Boolean);
};

const getScriptureCoverUrl = (row: any): string => {
  const url = normalizeString(row.cover_image_url ?? row.coverImageUrl ?? row.image_url ?? row.imageUrl ?? row.coverUrl, '');
  return url || FALLBACK_SCRIPTURE_IMAGE;
};

export const normalizePublishedScripture = (row: any): PublishedScripture => ({
  id: normalizeString(row.id, ''),
  name: normalizeString(row.name ?? row.title, 'Untitled scripture'),
  description: normalizeString(row.description ?? row.summary ?? row.short_description ?? '', ''),
  cover_image_url: getScriptureCoverUrl(row),
  category: normalizeString(row.category ?? row.category_name ?? '', ''),
  status: normalizeString(row.status, ''),
  image: getScriptureCoverUrl(row),
});

export const normalizePublishedChapter = (row: any): PublishedChapter => {
  const chapterNumber = Number(row.chapter_number ?? row.chapterNumber ?? row.number ?? 0);
  const titleText = normalizeString(row.title ?? row.name ?? `Chapter ${chapterNumber}`, '');
  const subtitleText = normalizeString(row.subtitle ?? row.short_title ?? row.subTitle ?? '', '');
  const imageUrl = normalizeString(row.image_url ?? row.imageUrl ?? row.cover_image_url ?? row.coverImageUrl ?? '', '');
  const rawSlokaCount = row.sloka_count ?? row.slokaCount ?? row.total_verses ?? row.totalVerses;
  const slokaCount = rawSlokaCount === null || rawSlokaCount === undefined || rawSlokaCount === ''
    ? undefined
    : Number(rawSlokaCount);

  return {
    id: normalizeString(row.id, ''),
    scripture_id: normalizeString(row.scripture_id ?? row.scriptureId, ''),
    chapter_number: chapterNumber,
    title: titleText,
    subtitle: subtitleText,
    description: normalizeString(row.description ?? row.summary ?? '', ''),
    image_url: imageUrl,
    sloka_count: slokaCount,
    number: chapterNumber,
    totalVerses: slokaCount,
    image: imageUrl || FALLBACK_SCRIPTURE_IMAGE,
    status: normalizeString(row.status, ''),
  };
};

export async function fetchPublishedScriptures(): Promise<PublishedScripture[]> {
  const { data, error } = await supabase
    .from('scriptures')
    .select('*')
    .eq('status', 'Published')
    .order('name', { ascending: true });

  if (error) {
    console.error('Scripture fetch failed:', error.message);
    throw new Error('Unable to load scriptures. Please try again.');
  }

  return (data ?? []).map(normalizePublishedScripture).filter(item => item.id);
}

export async function fetchPublishedChapters(scriptureId: string): Promise<PublishedChapter[]> {
  if (!scriptureId) return [];

  const { data, error } = await supabase
    .from('chapters')
    .select('*')
    .eq('scripture_id', scriptureId)
    .eq('status', 'Published')
    .order('chapter_number', { ascending: true });

  if (error) {
    console.error('Chapter fetch failed:', error.message);
    throw new Error('Unable to load chapters. Please try again.');
  }

  return (data ?? [])
    .map(normalizePublishedChapter)
    .filter(item => item.id)
    .sort((a, b) => (a.chapter_number ?? 0) - (b.chapter_number ?? 0));
}

export async function fetchPublishedScriptureCounts(
  scriptureIds: string[],
): Promise<Record<string, PublishedScriptureCounts>> {
  const ids = [...new Set(scriptureIds.filter(Boolean))];
  if (!ids.length) return {};

  const { data, error } = await supabase
    .from('chapters')
    .select('scripture_id, sloka_count')
    .in('scripture_id', ids)
    .eq('status', 'Published');
  if (error) {
    console.error('Scripture counts fetch failed:', error.message);
    throw new Error('Unable to load scripture counts. Please try again.');
  }

  const counts: Record<string, PublishedScriptureCounts> = {};
  for (const id of ids) counts[id] = { chapters: 0, slokas: 0 };
  for (const row of data ?? []) {
    const count = counts[row.scripture_id];
    if (!count) continue;
    count.chapters += 1;
    if (row.sloka_count === null || row.sloka_count === undefined) count.slokas = null;
    else if (count.slokas !== null) count.slokas += Number(row.sloka_count);
  }
  return counts;
}

export async function fetchPublishedSlokas(chapterId: string): Promise<SlokaMetadata[]> {
  if (!chapterId) return [];
  const { data, error } = await supabase
    .from('slokas')
    .select('id, chapter_id, verse_number, verse_id, json_url, status, audio_url, audio_r2_key, audio_r2_path, audio_status, audio_duration_seconds, audio_file_size_bytes, audio_updated_at')
    .eq('chapter_id', chapterId)
    .eq('status', 'Published')
    .order('verse_number', { ascending: true });
  if (error) {
    console.error('Slokas fetch failed:', error.message);
    throw new Error('Unable to load Slokas. Please try again.');
  }
  return (data ?? []).map(normalizeSlokaMetadata).filter(s => s.id && s.json_url);
}

const MAX_CACHED_VERSE_JSON = 256;
const MAX_CONCURRENT_VERSE_JSON_FETCHES = 6;
const verseJsonCache = new Map<string, any>();
const verseJsonRequests = new Map<string, Promise<any>>();

function cacheVerseJson(jsonUrl: string, payload: any): void {
  verseJsonCache.delete(jsonUrl);
  verseJsonCache.set(jsonUrl, payload);
  if (verseJsonCache.size > MAX_CACHED_VERSE_JSON) {
    const oldestUrl = verseJsonCache.keys().next().value;
    if (oldestUrl !== undefined) verseJsonCache.delete(oldestUrl);
  }
}

export function getCachedSlokaJson(jsonUrl: string): { found: boolean; payload: any } {
  if (!jsonUrl || !verseJsonCache.has(jsonUrl)) return { found: false, payload: undefined };
  const payload = verseJsonCache.get(jsonUrl);
  cacheVerseJson(jsonUrl, payload);
  return { found: true, payload };
}

async function fetchVerseJson(jsonUrl: string, cacheMode: RequestCache = 'default'): Promise<any> {
  if (!jsonUrl) throw new Error('No json_url provided');

  const cached = getCachedSlokaJson(jsonUrl);
  if (cached.found) return cached.payload;

  const pending = verseJsonRequests.get(jsonUrl);
  if (pending) return pending;

  const request = (async () => {
    const response = cacheMode === 'force-cache'
      ? await fetch(jsonUrl, { cache: cacheMode })
      : await fetch(jsonUrl);
    if (!response.ok) throw new Error(`R2 fetch failed: ${response.status}`);
    const payload = await response.json();
    cacheVerseJson(jsonUrl, payload);
    return payload;
  })().finally(() => {
    if (verseJsonRequests.get(jsonUrl) === request) verseJsonRequests.delete(jsonUrl);
  });
  verseJsonRequests.set(jsonUrl, request);
  return request;
}

export function fetchSlokaJson(jsonUrl: string): Promise<any> {
  return fetchVerseJson(jsonUrl);
}

export async function fetchAvailableLanguagesForChapter(scriptureId: string, chapterId: string): Promise<string[]> {
  if (!scriptureId || !chapterId) return [];

  const hasChapterMetadata = await supabase
    .from('chapters')
    .select('id, available_languages, language_codes, languages, status')
    .eq('id', chapterId)
    .maybeSingle();

  if (!hasChapterMetadata.error && hasChapterMetadata.data) {
    const chapterMeta = hasChapterMetadata.data as any;
    const languages = parseLanguageList(
      chapterMeta.available_languages ?? chapterMeta.language_codes ?? chapterMeta.languages ?? chapterMeta.languageList ?? chapterMeta.locales
    );
    if (languages.length) return languages;
  }

  const { data, error } = await supabase
    .from('slokas')
    .select('id, json_url, status')
    .eq('chapter_id', chapterId)
    .eq('status', 'Published')
    .limit(1);

  if (error || !data?.length) {
    console.error('Language metadata fetch failed:', error?.message);
    return [];
  }

  // Languages live inside the R2 JSON — fetch the first sloka to discover them
  const firstRow = (data as any[])[0];
  const jsonUrl = normalizeString(firstRow?.json_url ?? '', '');
  if (!jsonUrl) return [];

  try {
    const payload = await fetchVerseJson(jsonUrl, 'force-cache');
    const langs = Object.keys(payload?.languages ?? {}).map(normalizeLanguageCode).filter(Boolean);
    return langs.length ? langs : [];
  } catch {
    return [];
  }
}

const buildVerseId = (payload: any, fallback: string) => {
  const candidate = normalizeString(payload?.id ?? payload?.verse_id ?? payload?.verseId ?? '', '');
  return candidate || fallback;
};

const getLanguageData = (payload: any, language: string): any => {
  if (!payload) return {};

  const normalized = normalizeLanguageCode(language);
  const candidate = payload.languages?.[normalized] ?? payload.languages?.[language] ?? payload.language?.[normalized] ?? payload.language?.[language];
  if (candidate) return candidate;

  const keys = Object.keys(payload.languages ?? {});
  if (normalized && keys.some(key => normalizeLanguageCode(key) === normalized)) {
    return payload.languages[keys.find(key => normalizeLanguageCode(key) === normalized)];
  }

  return payload[normalized] ?? payload[language] ?? {};
};

export const parseVersePayload = (payload: any, language: string, fallbackId: string): DynamicVerse => {
  const langData = getLanguageData(payload, language);
  const verseNumber = Number(payload?.verse_number ?? payload?.verseNumber ?? payload?.number ?? 0);
  const sanskritText = normalizeString(
    payload?.sanskrit?.devanagari ?? payload?.sanskrit ?? payload?.devanagari ?? payload?.text ?? '',
  );
  const transliteration = normalizeString(
    payload?.sanskrit?.transliteration ?? payload?.transliteration ?? payload?.romanized ?? '',
  );

  return {
    id: buildVerseId(payload, fallbackId),
    chapterNumber: Number(payload?.chapter_number ?? payload?.chapterNumber ?? 0),
    verseNumber,
    sanskrit: sanskritText,
    transliteration,
    translation: normalizeString(langData.translation ?? langData.text ?? langData.meaning ?? '', ''),
    explanation: normalizeString(langData.explanation ?? langData.commentary ?? '', ''),
    meaning: normalizeString(langData.meaning ?? langData.translation ?? '', ''),
    example: normalizeString(langData.example ?? '', ''),
  };
};

type ChapterVerseLoad = { verses: DynamicVerse[]; hasFailures: boolean };
const chapterVerseRequests = new Map<string, Promise<ChapterVerseLoad>>();

async function fetchChapterVerseJson(jsonUrl: string): Promise<any> {
  if (!jsonUrl) return null;
  return fetchVerseJson(jsonUrl, 'force-cache');
}

async function loadChapterVersePayloads(
  chapterId: string,
  language: string,
): Promise<ChapterVerseLoad> {
  const { data: rows, error } = await supabase
    .from('slokas')
    .select('id, chapter_id, verse_number, verse_id, json_url, status')
    .eq('chapter_id', chapterId)
    .eq('status', 'Published')
    .order('verse_number', { ascending: true });

  if (error) {
    console.error('Slokas fetch failed:', error.message);
    return { verses: [], hasFailures: true };
  }

  const orderedRows = rows ?? [];
  const verseResults: Array<DynamicVerse | null> = new Array(orderedRows.length).fill(null);
  let hasFailures = false;
  let nextIndex = 0;

  const worker = async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= orderedRows.length) return;

      const row = orderedRows[index] as any;
      const jsonUrl = normalizeString(row.json_url ?? row.jsonUrl ?? row.url ?? row.source_url ?? '');
      if (!jsonUrl) continue;

      try {
        const payload = await fetchChapterVerseJson(jsonUrl);
        if (!payload) continue;
        verseResults[index] = parseVersePayload(
          payload,
          language,
          normalizeString(row.verse_id ?? row.id, `${chapterId}.${row.verse_number ?? ''}`),
        );
      } catch (error) {
        hasFailures = true;
        console.error('Verse JSON fetch failed:', row.verse_id ?? row.id, error);
      }
    }
  };

  const workerCount = Math.min(MAX_CONCURRENT_VERSE_JSON_FETCHES, orderedRows.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return {
    verses: verseResults.filter((item): item is DynamicVerse => item !== null),
    hasFailures,
  };
}

export async function loadChapterVersesForLanguage(
  scriptureId: string,
  chapterId: string,
  language: string,
  cache: Map<string, DynamicVerse[]>
): Promise<DynamicVerse[]> {
  const cacheKey = `${scriptureId}:${chapterId}:${language}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey)!;

  let request = chapterVerseRequests.get(cacheKey);
  if (!request) {
    request = loadChapterVersePayloads(chapterId, language);
    chapterVerseRequests.set(cacheKey, request);
  }

  try {
    const result = await request;
    if (!result.hasFailures) cache.set(cacheKey, result.verses);
    return result.verses;
  } finally {
    if (chapterVerseRequests.get(cacheKey) === request) chapterVerseRequests.delete(cacheKey);
  }
}

export function getLanguageLabel(languageCode: string): string {
  const normalized = normalizeLanguageCode(languageCode);
  return LANGUAGE_LABELS[normalized] ?? normalized.toUpperCase();
}

export function getDefaultLanguagePreference(languageOptions: string[], preferred?: string): string | null {
  if (!languageOptions.length) return null;

  const normalizedPreference = normalizeLanguageCode(preferred ?? 'en');
  if (normalizedPreference && languageOptions.includes(normalizedPreference)) return normalizedPreference;

  return languageOptions[0] ?? null;
}
