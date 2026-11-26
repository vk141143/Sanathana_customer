import { registerAudioFocus } from '../../lib/audioFocus';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';

// Populate with approved recordings of the exact prompts. No invented URLs or paid TTS calls.
export const JOURNEY_VOICE_ASSETS: Partial<Record<string, string>> = {};
export function DivineVoicePrompt({ prompt, autoPlay, onAttempt }: {
  prompt: string; autoPlay: boolean; onAttempt: () => void;
}) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const attempted = useRef(false);
  const [unavailable, setUnavailable] = useState(false);
  const play = useCallback(() => {
    audio.current?.pause();
    const source = JOURNEY_VOICE_ASSETS[prompt];
    if (!source) { setUnavailable(true); return; }
    const player = registerAudioFocus(new Audio(source));
    audio.current = player;
    player.onerror = () => setUnavailable(true);
    void player.play().catch(() => setUnavailable(true));
  }, [prompt]);
  useEffect(() => {
    // Delayed start is cancelled by StrictMode's rehearsal cleanup.
    const timer = window.setTimeout(() => {
      if (autoPlay && !attempted.current) { attempted.current = true; onAttempt(); play(); }
    }, 0);
    const stop = () => { if (document.hidden) audio.current?.pause(); };
    document.addEventListener('visibilitychange', stop);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', stop);
      if (audio.current) { audio.current.pause(); audio.current.removeAttribute('src'); audio.current.load(); }
    };
  }, [prompt, play]);
  return <button type="button" onClick={play} className="journey-speaker" aria-label="Replay voice prompt"
    title={unavailable ? 'Voice recording unavailable; please read the prompt.' : 'Replay voice prompt'}>
    <Volume2 size={18} aria-hidden="true" />
    {unavailable && <span className="sr-only" role="status">Voice unavailable. Please read the prompt.</span>}
  </button>;
}
