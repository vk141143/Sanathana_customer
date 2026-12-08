import { BookOpen, Flower2, Languages, Leaf, ScrollText } from 'lucide-react';
import type { DynamicVerse } from '../../lib/scriptureLibrary';
import { CHANT_EXPERIENCE_LANGUAGES } from '../../lib/chantExperienceSettings';
import { TranslationAudioControl } from '../TranslationAudioControl';

export const SLOKA_SECTIONS = [
  { id: 'lyrics', label: 'Lyrics', Icon: BookOpen },
  { id: 'meaning', label: 'Meaning', Icon: Flower2 },
  { id: 'example', label: 'Real-Life Example', Icon: Leaf },
  { id: 'reference', label: 'Reference', Icon: ScrollText },
] as const;
export type SlokaSection = typeof SLOKA_SECTIONS[number]['id'];
export interface SlokaContentProps {
  slokaId: string;
  title: string;
  verse: DynamicVerse | null;
  language: string;
  onLanguageChange: (language: string) => void;
  reference: string[];
  learnings: string[];
  error?: string;
}
export function SlokaLanguageSelector({ language, onLanguageChange }: Pick<SlokaContentProps, 'language' | 'onLanguageChange'>) {
  return <label className="chant-exp-language-select sloka-language-select"><Languages size={17} /><span>Reading language</span>
    <select aria-label="Reading language" value={language} onChange={event => onLanguageChange(event.target.value)}>
      {Object.entries(CHANT_EXPERIENCE_LANGUAGES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
    </select>
  </label>;
}
export function SlokaContent({ section, ...props }: SlokaContentProps & { section: SlokaSection }) {
  const { verse, language, error } = props;
  if (section !== 'reference' && !verse) return <p role="status">{error || 'Loading Sloka text…'}</p>;
  return <div className="sloka-section-copy" lang={language}>
    {section === 'lyrics' && <>
      <p className="chant-exp-lyrics" lang="sa">{verse?.sanskrit || 'Sanskrit text is not available.'}</p>
      {verse?.transliteration && <p className="chant-exp-transliteration" lang="sa-Latn">{verse.transliteration}</p>}
      {verse?.translation ? <p>{verse.translation}</p> : language !== 'sa' && <p className="chant-exp-muted">Translation is not available in this language.</p>}
    </>}
    {section === 'meaning' && <>
      <h3>Meaning</h3><p>{verse?.meaning || verse?.translation || 'Meaning is not available in this language.'}</p>
      {verse?.explanation && <><h3>Explanation</h3><p>{verse.explanation}</p></>}
    </>}
    {verse?.translation && language !== 'sa' && <div hidden={section !== 'meaning'} key={`${props.slokaId}:${language}`}><TranslationAudioControl slokaId={props.slokaId} language={language} translation={verse.translation} /></div>}
    {section === 'example' && <><h3>Real-Life Example</h3><p>{verse?.example?.trim() || 'No real-life example is available for this sloka in this language.'}</p></>}
    {section === 'reference' && <>
      <h3>Reference</h3>{props.reference.map((line, index) => <p key={index}>{line}</p>)}
      {props.learnings.length > 0 && <><h3>Key Learnings</h3><ul>{props.learnings.map((line, index) => <li key={index}>{line}</li>)}</ul></>}
    </>}
  </div>;
}
