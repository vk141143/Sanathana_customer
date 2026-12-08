import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatTrackDuration,
  SUPPORTED_MEDITATION_LANGUAGES,
} from '../src/lib/meditationLibrary';

// --- formatTrackDuration ---

test('formatTrackDuration formats whole minutes and seconds', () => {
  assert.equal(formatTrackDuration(0), '0:00');
  assert.equal(formatTrackDuration(60), '1:00');
  assert.equal(formatTrackDuration(90), '1:30');
  assert.equal(formatTrackDuration(3661), '61:01');
});

test('formatTrackDuration returns empty string for null or invalid input', () => {
  assert.equal(formatTrackDuration(null), '');
  assert.equal(formatTrackDuration(-1), '');
  assert.equal(formatTrackDuration(NaN), '');
  assert.equal(formatTrackDuration(Infinity), '');
});

// --- SUPPORTED_MEDITATION_LANGUAGES ---

test('SUPPORTED_MEDITATION_LANGUAGES includes all seven required languages', () => {
  const codes = SUPPORTED_MEDITATION_LANGUAGES.map(l => l.code);
  for (const code of ['en', 'te', 'hi', 'kn', 'ml', 'ta', 'sa']) {
    assert.ok(codes.includes(code), `Missing language: ${code}`);
  }
  assert.equal(codes.length, 7);
});

test('SUPPORTED_MEDITATION_LANGUAGES entries have non-empty labels', () => {
  for (const lang of SUPPORTED_MEDITATION_LANGUAGES) {
    assert.ok(lang.label.trim().length > 0, `Empty label for code: ${lang.code}`);
  }
});

// --- Fetch function exports ---

test('meditationLibrary exports the three fetch functions', async () => {
  // Import only the type-safe exports that do not touch import.meta.env at module load time.
  // The fetch functions themselves are async and only call supabase when invoked.
  const mod = await import('../src/lib/meditationLibrary');
  assert.equal(typeof mod.fetchMeditationAlbums, 'function');
  assert.equal(typeof mod.fetchMeditationTracks, 'function');
  assert.equal(typeof mod.fetchMeditationBellSounds, 'function');
  assert.equal(typeof mod.formatTrackDuration, 'function');
  assert.ok(Array.isArray(mod.SUPPORTED_MEDITATION_LANGUAGES));
});

