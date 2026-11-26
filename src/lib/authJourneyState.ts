import { CHECKPOINTS, INTRO_FRAMES, checkpointsFor, type Checkpoint, type JourneyMode } from './introSequence';

export const JOURNEY_KEY = 'sanatana_auth_journey_v1';
export interface JourneyState {
  mode: JourneyMode;
  position: number;
  phase: 'playing' | Checkpoint;
  completed: Checkpoint[];
  email: string;
  fullName: string;
  mobile: string;
  requestedAt: number;
  verified: boolean;
  authenticated: boolean;
  spoken: Checkpoint[];
}
export function newJourney(mode: JourneyMode): JourneyState {
  return { mode, position: 0, phase: 'playing', completed: [], email: '', fullName: '', mobile: '', requestedAt: 0,
    verified: false, authenticated: false, spoken: [] };
}
export function readJourney(): JourneyState | null {
  try {
    const value = JSON.parse(localStorage.getItem(JOURNEY_KEY) || 'null');
    if (!value || !['register', 'login'].includes(value.mode) || !Number.isInteger(value.position) ||
      value.position < 0 || value.position >= INTRO_FRAMES.length ||
      !['playing', ...Object.keys(CHECKPOINTS)].includes(value.phase) ||
      !['email', 'fullName', 'mobile'].every(key => typeof value[key] === 'string') ||
      !Number.isFinite(value.requestedAt) || !Array.isArray(value.completed) || !Array.isArray(value.spoken)) return null;
    const allowed = checkpointsFor(value.mode);
    if (value.phase !== 'playing' && (!allowed.includes(value.phase) || value.position !== CHECKPOINTS[value.phase as Checkpoint])) return null;
    return { mode: value.mode, position: value.position, phase: value.phase, email: value.email,
      fullName: value.fullName, mobile: value.mobile, requestedAt: value.requestedAt,
      verified: value.verified === true, authenticated: value.authenticated === true,
      completed: value.completed.filter((key: Checkpoint) => allowed.includes(key)),
      spoken: value.spoken.filter((key: Checkpoint) => allowed.includes(key)) };
  } catch { return null; }
}
export function saveJourney(state: JourneyState): void {
  // Explicit allowlist. Authentication flags are hints only; server session is revalidated.
  const { mode, position, phase, completed, email, fullName, mobile, requestedAt, verified, authenticated, spoken } = state;
  localStorage.setItem(JOURNEY_KEY, JSON.stringify({ mode, position, phase, completed, email, fullName, mobile,
    requestedAt, verified, authenticated, spoken }));
}
export function clearJourney() { localStorage.removeItem(JOURNEY_KEY); }
export function normalizeMobile(value: string): string | null {
  const digits = value.replace(/[\s()+-]/g, '');
  const local = digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? `+91${local}` : null;
}
