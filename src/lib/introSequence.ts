import scenes from './introFrames.json';

export const INTRO_FRAME_MS = 1000 / 24;
export const INTRO_BUFFER_SIZE = 8;
export const INTRO_END_MS = 500;
/** Gapless MP3 duration: Xing 1369 frames, minus 576 delay and 1476 padding samples at 44100 Hz.
 * The runtime controller uses HTMLAudioElement.duration as its clock. */
export const INTRO_AUDIO_DURATION_MS = (1369 * 1152 - 576 - 1476) / 44100 * 1000;
const scene = (name: keyof typeof scenes, first = 0, end = scenes[name].length) =>
  scenes[name].slice(first, end).map(file => `/intro_video/${name}/${file}`);
export const INTRO_FRAMES = [
  ...scene('scene01'), ...scene('scene02'), ...scene('scene03'),
  ...scene('scene04', 0, 38), ...scene('scene08'), ...scene('scene04', 48),
  ...scene('scene05'), ...scene('scene06'), ...scene('scene07'),
];
export const INTRO_SYNCED_FRAME_MS = INTRO_AUDIO_DURATION_MS / INTRO_FRAMES.length;
export function introPosition(sceneNumber: number, frameNumber: number): number {
  const folder = `scene${String(sceneNumber).padStart(2, '0')}`;
  const position = INTRO_FRAMES.findIndex(url => {
    const [, sceneName, file] = url.split('/').slice(1);
    const number = file.match(/(?:frame-|extractor-)(\d+)/)?.[1];
    return sceneName === folder && Number(number) === frameNumber;
  });
  if (position < 0) throw new Error(`Frame ${sceneNumber}:${frameNumber} is not in the intro sequence.`);
  return position;
}
export type JourneyMode = 'register' | 'login';
export type Checkpoint = 'email' | 'otp' | 'name' | 'mobile' | 'password' | 'final';
export const CHECKPOINTS: Record<Checkpoint, number> = {
  email: scenes.scene01.length + scenes.scene02.length - 1,
  otp: introPosition(3, 57), name: introPosition(3, 81),
  mobile: introPosition(5, 117), password: introPosition(7, 77), final: INTRO_FRAMES.length - 1,
};
export function checkpointsFor(mode: JourneyMode): Checkpoint[] {
  return mode === 'register' ? ['email', 'otp', 'name', 'mobile', 'password', 'final'] : ['email', 'password', 'final'];
}
