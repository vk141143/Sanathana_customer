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
    const { data: albumData, error: albumErr } = await supabase
      .from('albums')
      .select('*')
      .in('status', ['Public', 'Premium'])
      .order('created_at', { ascending: false });

    if (albumErr) throw albumErr;

    const { data: trackData, error: trackErr } = await supabase
      .from('audio_tracks')
      .select('*')
      .eq('status', 'Active')
      .order('created_at', { ascending: true });

    if (trackErr) throw trackErr;

    const albumsWithTracks = (albumData as SupabaseAlbum[]).map(album => ({
      ...album,
      tracks: (trackData as SupabaseTrack[]).filter(t => t.album_id === album.id),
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
