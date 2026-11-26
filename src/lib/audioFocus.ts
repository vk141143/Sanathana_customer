// All media entry points share this authority, including detached Audio elements.
let active: HTMLMediaElement | null = null;
export function claimAudioFocus(media: HTMLMediaElement) {
  if (active && active !== media) active.pause();
  active = media;
}
export function registerAudioFocus<T extends HTMLMediaElement>(media: T): T {
  media.addEventListener?.('play', () => claimAudioFocus(media));
  return media;
}
export function observeDocumentAudio() {
  const onPlay = (event: Event) => {
    if (event.target instanceof HTMLMediaElement) claimAudioFocus(event.target);
  };
  document.addEventListener('play', onPlay, true);
  return () => document.removeEventListener('play', onPlay, true);
}
