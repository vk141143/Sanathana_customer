import { Browser } from '@capacitor/browser';

export interface TrackSourceInformation {
  source_youtube_url: string | null;
  source_channel_name: string | null;
  source_description: string | null;
}

const sourceCache = new Map<string, TrackSourceInformation>();
const sourceRequests = new Map<string, Promise<TrackSourceInformation>>();
type SourceQueryResult = {
  data: Partial<TrackSourceInformation> | null;
  error: { message: string } | null;
};
type SourceInformationClient = {
  from(table: 'audio_tracks'): {
    select(columns: 'source_youtube_url,source_channel_name,source_description'): {
      eq(column: 'id', value: string): {
        maybeSingle(): PromiseLike<SourceQueryResult>;
      };
    };
  };
};
const emptySourceInformation = (): TrackSourceInformation => ({
  source_youtube_url: null,
  source_channel_name: null,
  source_description: null,
});

export function normalizeTrackSourceInformation(value: Partial<TrackSourceInformation> | null | undefined): TrackSourceInformation {
  const normalize = (field: string | null | undefined) => field?.trim() || null;
  return {
    source_youtube_url: normalize(value?.source_youtube_url),
    source_channel_name: normalize(value?.source_channel_name),
    source_description: normalize(value?.source_description),
  };
}

export function hasTrackSourceInformation(value: TrackSourceInformation): boolean {
  return !!(value.source_youtube_url || value.source_channel_name || value.source_description);
}

export async function fetchTrackSourceInformation(trackId: string, signal?: AbortSignal, client?: SourceInformationClient): Promise<TrackSourceInformation> {
  const cached = sourceCache.get(trackId);
  if (cached) return cached;
  if (signal?.aborted) throw new DOMException('The source information request was cancelled.', 'AbortError');

  let request = sourceRequests.get(trackId);
  if (!request) {
    request = (async () => {
      const result = client
        ? await client.from('audio_tracks')
          .select('source_youtube_url,source_channel_name,source_description')
          .eq('id', trackId)
          .maybeSingle()
        : await (async () => {
          const { supabase } = await import('../../lib/supabase');
          return supabase.from('audio_tracks')
            .select('source_youtube_url,source_channel_name,source_description')
            .eq('id', trackId)
            .maybeSingle();
        })();
      const { data, error } = result;
      if (error) throw new Error(error.message);

      const information = normalizeTrackSourceInformation(data ?? emptySourceInformation());
      sourceCache.set(trackId, information);
      return information;
    })();
    sourceRequests.set(trackId, request);
    void request.then(() => {
      if (sourceRequests.get(trackId) === request) sourceRequests.delete(trackId);
    }, () => {
      if (sourceRequests.get(trackId) === request) sourceRequests.delete(trackId);
    });
  }
  const information = await request;
  if (signal?.aborted) throw new DOMException('The source information request was cancelled.', 'AbortError');
  return information;
}

export function getYouTubeVideoId(value: string | null | undefined): string | null {
  if (!value) return null;

  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase();
    const allowedHosts = new Set([
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'music.youtube.com',
      'youtube-nocookie.com',
      'www.youtube-nocookie.com',
      'youtu.be',
      'www.youtu.be',
    ]);
    if (!allowedHosts.has(host)) return null;

    let videoId: string | null = null;
    if (host === 'youtu.be' || host === 'www.youtu.be') {
      const pathSegments = url.pathname.split('/').filter(Boolean);
      videoId = pathSegments.length === 1 ? pathSegments[0] : null;
    } else if (url.pathname === '/watch') {
      videoId = url.searchParams.get('v');
    } else {
      const match = url.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})\/?$/);
      videoId = match?.[1] ?? null;
    }

    return videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId) ? videoId : null;
  } catch {
    return null;
  }
}

export function getYouTubeEmbedUrl(value: string | null | undefined): string | null {
  const videoId = getYouTubeVideoId(value);
  return videoId
    ? `https://www.youtube-nocookie.com/embed/${videoId}?playsinline=1&autoplay=0&controls=1&rel=0`
    : null;
}

export function openOriginalYouTubeVideo(videoId: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    return Promise.reject(new Error('This YouTube video link is not valid.'));
  }
  return Browser.open({ url: `https://www.youtube.com/watch?v=${videoId}` });
}
