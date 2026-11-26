import { publicContent } from '../lib/publicContentCache';
import { supabase } from '../lib/supabase';

export interface PravachanaCategory {
  id: string; name: string; description: string; thumbnail_url: string | null;
}
export interface PravachanaSpeaker {
  id: string; name: string; profile_image_url: string | null; biography: string;
  discourse_count?: number;
}
export interface Discourse {
  id: string; title: string; description: string; short_description: string;
  audio_url: string; thumbnail_url: string | null; duration_seconds: number;
  language: string; category_id: string; speaker_id: string;
  is_featured: boolean; display_order: number; episode_number: number | null; tags: string[] | null;
}

// ── Public catalogue helpers ──────────────────────────────────────────────────

export async function getPravachanaOptions() {
  const [categories, speakers, languages] = await Promise.all([
    supabase.from('pravachana_categories').select('id,name,description,thumbnail_url').eq('is_active', true).order('display_order').order('name'),
    supabase.from('pravachana_speakers').select('id,name,profile_image_url,biography').eq('is_active', true).order('name'),
    supabase.from('pravachana_languages').select('*'),
  ]);
  if (categories.error) throw categories.error;
  if (speakers.error) throw speakers.error;
  return {
    categories: categories.data as PravachanaCategory[],
    speakers: speakers.data as PravachanaSpeaker[],
    languages: (languages.data ?? []) as { code: string; name: string }[],
  };
}

// ── Spotify-style browsing ────────────────────────────────────────────────────

/** All active speakers, each with a count of their published discourses. */
export async function getSpeakers(): Promise<PravachanaSpeaker[]> {
  return publicContent(`pravachana_speakers`, async () => {
  const { data, error } = await supabase
    .from('pravachana_speakers')
    .select('id,name,profile_image_url,biography')
    .eq('is_active', true)
    .order('name');
  if (error) throw error;
  return data as PravachanaSpeaker[];
  });
}

/**
 * Categories that have at least one published discourse for a given speaker.
 * Each category acts as an "album" in the Spotify metaphor.
 */
export async function getAlbumsForSpeaker(speakerId: string): Promise<PravachanaCategory[]> {
  return publicContent(`pravachana_albums_${speakerId}`, async () => {
  // Fetch all published discourses for this speaker, then derive unique categories
  const { data, error } = await supabase
    .from('pravachanas')
    .select('category_id, pravachana_categories!inner(id,name,description,thumbnail_url,is_active,display_order)')
    .eq('speaker_id', speakerId);
  if (error) throw error;

  // Deduplicate by category id, preserving order
  const seen = new Set<string>();
  const albums: PravachanaCategory[] = [];
  for (const row of (data ?? []) as any[]) {
    const cat = row.pravachana_categories;
    if (cat && !seen.has(cat.id)) {
      seen.add(cat.id);
      albums.push({ id: cat.id, name: cat.name, description: cat.description, thumbnail_url: cat.thumbnail_url });
    }
  }
  return albums;
  });
}

/** All published tracks for a speaker within a category, ordered by episode_number then display_order. */
export async function getTracksForAlbum(speakerId: string, categoryId: string): Promise<Discourse[]> {
  return publicContent(`pravachana_tracks_${speakerId}_${categoryId}`, async () => {
  const { data, error } = await supabase
    .from('pravachanas')
    .select('id,title,description,short_description,audio_url,thumbnail_url,duration_seconds,language,category_id,speaker_id,is_featured,display_order,episode_number,tags')
    .eq('speaker_id', speakerId)
    .eq('category_id', categoryId)
    .order('episode_number', { ascending: true, nullsFirst: false })
    .order('display_order', { ascending: true, nullsFirst: false })
    .order('published_at', { ascending: true });
  if (error) throw error;
  return data as Discourse[];
  });
}

export async function getPravachanalu(filters: { category: string; speaker: string; language: string; search: string; page: number }) {
  let query = supabase
    .from('pravachanas')
    .select('id,title,description,short_description,audio_url,thumbnail_url,duration_seconds,language,category_id,speaker_id,is_featured,display_order,episode_number,tags', { count: 'exact' });

  if (filters.category) query = query.eq('category_id', filters.category);
  if (filters.speaker) query = query.eq('speaker_id', filters.speaker);
  if (filters.language) query = query.eq('language', filters.language);
  if (filters.search) query = query.ilike('title', `%${filters.search.replace(/[%_\\]/g, '\\$&')}%`);

  const result = await query
    .order('display_order', { ascending: true, nullsFirst: false })
    .order('published_at', { ascending: false })
    .range(filters.page * 12, filters.page * 12 + 11);

  if (result.error) throw result.error;
  return { items: result.data as Discourse[], count: result.count ?? 0 };
}

export async function getFeaturedPravachanalu(): Promise<Discourse[]> {
  const { data, error } = await supabase
    .from('pravachanas')
    .select('id,title,description,short_description,audio_url,thumbnail_url,duration_seconds,language,category_id,speaker_id,is_featured,display_order,episode_number,tags')
    .eq('is_featured', true)
    .order('display_order', { ascending: true, nullsFirst: false })
    .limit(6);
  if (error) throw error;
  return data as Discourse[];
}
