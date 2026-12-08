import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getMeditationScriptSteps,
  matchesMeditationFilter,
  practiceSupportsDuration,
} from '../src/components/meditation/meditationExperience';
import { getMeditationConfig } from '../src/services/sadhana/meditationConfig';
import { normalizeSadhanaPractice } from '../src/services/sadhana/practiceCatalog';

function practice(overrides: Record<string, unknown> = {}) {
  return normalizeSadhanaPractice({
    id: 'practice-1',
    name: 'Quiet Breath',
    slug: 'quiet-breath',
    category: 'meditation',
    is_active: true,
    meditation_type: 'breath_awareness',
    category_config: {},
    ...overrides,
  })!;
}

test('meditation library filters use the selected practice metadata', () => {
  const guided = practice({ id: 'guided', meditation_type: 'guided' });
  const chant = practice({
    id: 'chant',
    meditation_type: 'devotional',
    category_config: { mantra_text: 'Om' },
  });
  const breath = practice({ id: 'breath', meditation_type: 'breath_awareness' });

  assert.equal(matchesMeditationFilter(guided, 'guided'), true);
  assert.equal(matchesMeditationFilter(chant, 'chanting'), true);
  assert.equal(matchesMeditationFilter(breath, 'breathe'), true);
  assert.equal(matchesMeditationFilter(guided, 'breathe'), false);
  assert.equal(matchesMeditationFilter(guided, 'all'), true);
});

test('script steps use supported practice guidance and ignore unverified script metadata', () => {
  const withGuidance = practice({
    instructions: 'Follow your breath.',
    category_config: {
      script_steps: [{ title: 'Arrive', text: 'Settle in.' }],
      prompts: ['Unverified prompt'],
      breathing_guidance: 'Inhale gently.',
      end_instructions: 'Open your eyes.',
    },
  });
  const steps = getMeditationScriptSteps(withGuidance);

  assert.deepEqual(steps.map(step => step.title), [
    'Settle Into Stillness',
    'Breathe With Ease',
    'Closing Guidance',
  ]);
  assert.equal(getMeditationScriptSteps(practice()).length, 0);
});

test('quick practice duration availability follows the existing meditation config', () => {
  const configurable = practice({
    default_duration_seconds: 600,
    available_durations_seconds: [300, 600, 1200],
  });
  const fixed = practice({ id: 'fixed', duration_minutes: 10, target_type: 'duration', target_count: 10 });

  assert.equal(practiceSupportsDuration(configurable, 300), true);
  assert.equal(practiceSupportsDuration(configurable, 1200), true);
  assert.equal(practiceSupportsDuration(fixed, 300), false);
});

test('missing Admin duration and meditation type stay unavailable instead of receiving defaults', () => {
  const unconfigured = practice({ meditation_type: undefined });
  const content = getMeditationConfig(unconfigured);

  assert.equal(unconfigured.meditation_type, undefined);
  assert.equal(content.defaultDuration, null);
  assert.deepEqual(content.durations, []);
});
