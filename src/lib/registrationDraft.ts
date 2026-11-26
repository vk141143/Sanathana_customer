export type RegistrationStage = 'register-email' | 'register-otp' | 'register-complete';
export interface RegistrationDraft {
  stage: RegistrationStage;
  email: string;
  fullName: string;
  requestedAt: number;
}
const KEY = 'sanatana_registration_draft_v1';
export function readRegistrationDraft(): RegistrationDraft | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!value || !['register-email', 'register-otp', 'register-complete'].includes(value.stage)
      || typeof value.email !== 'string' || typeof value.fullName !== 'string'
      || !Number.isFinite(value.requestedAt)) return null;
    return { stage: value.stage, email: value.email, fullName: value.fullName, requestedAt: value.requestedAt };
  } catch { return null; }
}
export function saveRegistrationDraft(draft: RegistrationDraft): void {
  // Explicit allowlist: never persist passwords, OTPs or session tokens.
  localStorage.setItem(KEY, JSON.stringify({ stage: draft.stage, email: draft.email,
    fullName: draft.fullName, requestedAt: draft.requestedAt }));
}
export function clearRegistrationDraft(): void { localStorage.removeItem(KEY); }
