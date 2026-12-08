export type ChantTextSize = 'small' | 'medium' | 'large';
export type ChantScript = 'devanagari' | 'transliteration';
export type ChantTheme = 'temple-gold' | 'midnight';

export interface ChantExperienceSettings {
  textSize: ChantTextSize;
  script: ChantScript;
  theme: ChantTheme;
  volume: number;
  showTransliteration: boolean;
  showMeaning: boolean;
  showTranslation: boolean;
  highlightWhilePlaying: boolean;
  autoPlayNext: boolean;
  repeatSloka: boolean;
  language: string;
}

export const CHANT_EXPERIENCE_LANGUAGES: Readonly<Record<string, string>> = {
  sa: 'Sanskrit',
  en: 'English',
  te: 'Telugu',
  hi: 'Hindi',
  kn: 'Kannada',
  ta: 'Tamil',
  ml: 'Malayalam',
};

export const DEFAULT_CHANT_SETTINGS: ChantExperienceSettings = {
  textSize: 'medium',
  script: 'devanagari',
  theme: 'temple-gold',
  volume: 1,
  showTransliteration: true,
  showMeaning: true,
  showTranslation: true,
  highlightWhilePlaying: true,
  autoPlayNext: true,
  repeatSloka: false,
  language: 'en',
};

export function normalizeChantSettings(value: unknown, fallbackLanguage = 'en'): ChantExperienceSettings {
  if (!value || typeof value !== 'object') {
    return {
      ...DEFAULT_CHANT_SETTINGS,
      language: CHANT_EXPERIENCE_LANGUAGES[fallbackLanguage] ? fallbackLanguage : 'en',
    };
  }
  const saved = value as Partial<ChantExperienceSettings>;
  const language = typeof saved.language === 'string' && CHANT_EXPERIENCE_LANGUAGES[saved.language]
    ? saved.language
    : CHANT_EXPERIENCE_LANGUAGES[fallbackLanguage] ? fallbackLanguage : 'en';
  return {
    textSize: saved.textSize === 'small' || saved.textSize === 'large' ? saved.textSize : 'medium',
    script: saved.script === 'transliteration' ? 'transliteration' : 'devanagari',
    theme: saved.theme === 'midnight' ? 'midnight' : 'temple-gold',
    volume: typeof saved.volume === 'number' && Number.isFinite(saved.volume)
      ? Math.min(1, Math.max(0, saved.volume))
      : 1,
    showTransliteration: saved.showTransliteration !== false,
    showMeaning: saved.showMeaning !== false,
    showTranslation: saved.showTranslation !== false,
    highlightWhilePlaying: saved.highlightWhilePlaying !== false,
    autoPlayNext: saved.autoPlayNext !== false,
    repeatSloka: saved.repeatSloka === true,
    language,
  };
}
