import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeChantSettings } from '../src/lib/chantExperienceSettings';

test('chant preferences normalize invalid values and preserve supported settings', () => {
  const settings = normalizeChantSettings({
    textSize: 'large',
    script: 'transliteration',
    theme: 'midnight',
    volume: 4,
    showMeaning: false,
    showTranslation: true,
    highlightWhilePlaying: true,
    autoPlayNext: false,
    repeatSloka: true,
    language: 'te',
  });

  assert.deepEqual(settings, {
    textSize: 'large',
    script: 'transliteration',
    theme: 'midnight',
    volume: 1,
    showTransliteration: true,
    showMeaning: false,
    showTranslation: true,
    highlightWhilePlaying: true,
    autoPlayNext: false,
    repeatSloka: true,
    language: 'te',
  });
});

test('unsupported saved languages fall back to the current reading language', () => {
  assert.equal(normalizeChantSettings({ language: 'fr' }, 'kn').language, 'kn');
  assert.equal(normalizeChantSettings(null, 'xx').language, 'en');
});
