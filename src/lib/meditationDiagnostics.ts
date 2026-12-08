/** Opt-in, development-only catalogue diagnostics. Never include URLs, credentials or user data. */
export function meditationDiagnostic(event: string, details: Record<string, string | number | null>) {
  if (import.meta.env?.DEV && import.meta.env?.VITE_MEDITATION_DIAGNOSTICS === 'true') {
    console.info(`[meditation] ${event}`, details);
  }
}
