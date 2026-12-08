import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../../lib/supabase';

export interface SupabaseTrack {
  id: string;
  title: string;
  artist: string;
  album_id: string;
  language: string;
  duration: string;
  is_premium: boolean;
  audio_url: string;
  cover_url?: string;
  has_source_info?: boolean;
  status: 'Active' | 'Draft';
}

export interface SupabaseAlbum {
  id: string;
  title: string;
  artist: string;
  description: string;
  cover_url: string;
  status: 'Draft' | 'Premium' | 'Public';
  track_count: number;
  tracks?: SupabaseTrack[];
}

export function useSupabaseAudio() {
  const [albums, setAlbums] = useState<SupabaseAlbum[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const alive = useRef(false);
  const inFlight = useRef<Promise<void> | null>(null);
  const fetchAlbums = useCallback(() => {
    if (inFlight.current) return inFlight.current;
    const request = (async () => {
    setError(null);
    try {
    const [albumResult, trackResult, sourceTrackResult] = await Promise.all([
      supabase.from('albums')
        .select('id,title,artist,description,cover_url,status,track_count')
        .in('status', ['Public', 'Premium'])
        .order('created_at', { ascending: false }),
      supabase.from('audio_tracks')
        .select('id,title,artist,album_id,language,duration,is_premium,audio_url,status')
        .eq('status', 'Active')
        .order('created_at', { ascending: true }),
      supabase.from('audio_tracks')
        .select('id')
        .eq('status', 'Active')
        .or('source_youtube_url.not.is.null,source_channel_name.not.is.null,source_description.not.is.null'),
    ]);

    if (albumResult.error) throw albumResult.error;
    if (trackResult.error) throw trackResult.error;
    if (sourceTrackResult.error) throw sourceTrackResult.error;

    const sourceTrackIds = new Set((sourceTrackResult.data ?? []).map(track => track.id));
    const albumsWithTracks = (albumResult.data as SupabaseAlbum[]).map(album => ({
      ...album,
      tracks: (trackResult.data as SupabaseTrack[])
        .filter(track => track.album_id === album.id)
        .map(track => ({ ...track, has_source_info: sourceTrackIds.has(track.id) })),
    }));

    if (alive.current) setAlbums(albumsWithTracks);
    } catch (failure) {
      if (alive.current) setError(failure instanceof Error ? failure.message : 'Unable to load albums.');
    } finally { if (alive.current) setLoading(false); }
    })().finally(() => { inFlight.current = null; });
    inFlight.current = request;
    return request;
  }, []);

  useEffect(() => {
    alive.current = true;
    void fetchAlbums();

    const albumSub = supabase
      .channel('albums-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'albums' }, fetchAlbums)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'audio_tracks' }, fetchAlbums)
      .subscribe();

    return () => { alive.current = false; supabase.removeChannel(albumSub); };
  }, [fetchAlbums]);

  return { albums, loading, error, retry: () => { if (!albums.length) setLoading(true); return fetchAlbums(); } };
}
