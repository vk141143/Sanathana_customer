import type { SadhanaPractice } from '../../services/sadhana/practiceCatalog';
import { getMeditationConfig } from '../../services/sadhana/meditationConfig';

export type MeditationFilter = 'all' | 'guided' | 'chanting' | 'breathe';

export const MEDITATION_FILTERS: Array<{ id: MeditationFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'guided', label: 'Guided' },
  { id: 'chanting', label: 'Chanting' },
  { id: 'breathe', label: 'Breathe' },
];

export interface MeditationScriptStep {
  title: string;
  text: string;
}

export function matchesMeditationFilter(
  practice: SadhanaPractice,
  filter: MeditationFilter,
): boolean {
  if (filter === 'all') return true;

  const config = practice.category_config;
  const style = typeof config.meditation_style === 'string'
    ? config.meditation_style.toLowerCase()
    : '';
  const tags = practice.tags.map(tag => tag.toLowerCase());

  if (filter === 'guided') {
    return practice.meditation_type === 'guided' || style === 'guided' ||
      practice.practice_mode === 'guided_audio' || config.is_guided === true;
  }
  if (filter === 'chanting') {
    return practice.meditation_type === 'devotional' || style === 'mantra' ||
      typeof config.mantra_text === 'string' ||
      tags.some(tag => /chant|mantra|devotional/.test(tag));
  }
  return practice.meditation_type === 'breath_awareness' || style === 'breathing' ||
    tags.some(tag => /breath|breathing/.test(tag));
}

export function getMeditationScriptSteps(
  practice: SadhanaPractice,
  language = 'en',
): MeditationScriptStep[] {
  const content = getMeditationConfig(practice, language);
  const steps: MeditationScriptStep[] = [];

  const availableSteps: MeditationScriptStep[] = [
    { title: 'Settle Into Stillness', text: content.beginInstructions ?? content.instructions ?? '' },
    { title: 'Practice Instructions', text: content.instructions ?? '' },
    { title: 'Breathe With Ease', text: content.breathingGuidance ?? '' },
    { title: 'Closing Guidance', text: content.endInstructions ?? '' },
  ];

  for (const step of availableSteps) {
    if (step.text && !steps.some(existing => existing.text === step.text)) steps.push(step);
  }
  return steps;
}

export function practiceSupportsDuration(practice: SadhanaPractice, seconds: number): boolean {
  return getMeditationConfig(practice).durations.includes(seconds);
}
