import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import * as practiceCatalogue from '../src/services/sadhana/practiceCatalog';
import { normalizeSadhanaPractice } from '../src/services/sadhana/practiceCatalog';

test('Meditation renders Sadhana guidance and keeps timer and audio local without awarding XP', async () => {
  const row = normalizeSadhanaPractice({ id: 'meditation', name: 'Quiet', slug: 'quiet', category: 'meditation', is_active: true,
    completion_rule: 'audio_completed', practice_mode: 'guided_audio', duration_minutes: 5,
    meditation_category_id: 'category-1',
    guided_audio_url: 'https://media.example/guided.mp3', ambient_audio_url: 'https://media.example/ambient.mp3',
    category_config: { meditation_style: 'guided', begin_instructions: 'Sit comfortably', end_instructions: 'Open your eyes',
      breathing_guidance: 'Breathe slowly', localized_content: { en: { instructions: 'English instructions' }, te: { instructions: 'Reviewed Telugu instructions' } } },
  })!;
  (globalThis as any).__practiceCatalogue = practiceCatalogue;
  const actions: string[] = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => { actions.push('network'); throw new Error('Unexpected private request'); };
  const compiled = await build({ define: { 'import.meta.env.DEV': 'false' }, entryPoints: ['src/components/MeditationView.tsx'], bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external',
    plugins: [{ name: 'catalogue', setup(builder) {
      builder.onResolve({ filter: /practiceCatalog$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const fetchActiveMeditationPractices = async () => globalThis.__meditationPractices; export const fetchActiveMeditationCategories = async () => globalThis.__meditationCategories ?? []; export const getPracticeCoverImage = () => null; export const { getPracticeTarget, getPracticePresentation, isSafePlayableUrl, isPracticeComplete } = globalThis.__practiceCatalogue;', loader: 'js' }));
      builder.onResolve({ filter: /\.css$/ }, args => ({ path: args.path, namespace: 'style' }));
      builder.onLoad({ filter: /.*/, namespace: 'style' }, () => ({ contents: '', loader: 'js' }));
    } }],
  });
  (globalThis as any).__meditationPractices = [row];
  (globalThis as any).__meditationCategories = [{
    id: 'category-1', name: 'Stillness', slug: 'stillness', description: null,
    icon_url: null, cover_image_url: null, display_order: 0,
  }, {
    id: 'unlinked-category', name: 'Unlinked', slug: 'unlinked', description: null,
    icon_url: null, cover_image_url: null, display_order: 1,
  }];
  const module = { exports: {} as any };
  new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
  const View = module.exports.MeditationView;
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  let pauseCalls = 0;
  dom.window.HTMLMediaElement.prototype.pause = () => { pauseCalls += 1; };
  dom.window.HTMLMediaElement.prototype.play = () => Promise.resolve();
  const container = document.getElementById('root')!;
  const root = createRoot(container);
  const button = (label: string) => Array.from(container.querySelectorAll('button')).find(item => item.textContent?.trim() === label)!;
  const labeledButton = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  try {
    await act(async () => root.render(<View initialPractice={row} preferredLanguage="en" />));
    assert.match(container.textContent!, /Quiet/);
    await act(async () => button('Script').click());
    assert.match(container.textContent!, /Sit comfortably|Breathe slowly/);
    await act(async () => labeledButton('Next guidance').click());
    assert.match(container.textContent!, /English instructions/);
    assert.deepEqual(actions, []);
    await act(async () => root.render(<View initialPractice={row} preferredLanguage="te" />));
    assert.match(container.textContent!, /Reviewed Telugu instructions/);
    await act(async () => {
      window.history.replaceState({ tab: 'meditation', meditationStack: ['player'], meditationScreen: 'player' }, '', '#meditation');
      window.dispatchEvent(new dom.window.PopStateEvent('popstate'));
    });
    await act(async () => labeledButton('Start meditation').click());
    assert.deepEqual(actions, []);
    assert.equal(container.querySelectorAll('audio').length, 2);
    assert.equal(container.querySelector('audio[aria-label="Ambient meditation audio"]')?.hasAttribute('loop'), true);
    await act(async () => labeledButton('Pause meditation').click());
    await act(async () => labeledButton('Start meditation').click());
    assert.ok(labeledButton('Pause meditation'));
    const pauseCallsBeforeScript = pauseCalls;
    await act(async () => button('Script').click());
    assert.match(container.textContent!, /Meditation Script/);
    assert.equal(container.querySelectorAll('audio').length, 2);
    assert.equal(pauseCalls, pauseCallsBeforeScript);
    await act(async () => {
      window.history.replaceState({ tab: 'meditation', meditationStack: ['player'], meditationScreen: 'player' }, '', '#meditation');
      window.dispatchEvent(new dom.window.PopStateEvent('popstate'));
    });
    await act(async () => container.querySelector('audio[aria-label="Guided meditation audio"]')!.dispatchEvent(new dom.window.Event('ended')));
    assert.deepEqual(actions, []);
    assert.match(container.textContent!, /Guided audio has ended/);
    await act(async () => button('Finish meditation').click());
    assert.deepEqual(actions, []);
    assert.match(container.textContent!, /Meditation complete/);
    row.category_config.meditation_style = 'silent';
    row.completion_rule = 'manual';
    await act(async () => root.render(<View key="silent" initialPractice={row} />));
    await act(async () => labeledButton('Start meditation').click());
    assert.equal(container.querySelector('audio[aria-label="Guided meditation audio"]')?.getAttribute('src'), null);
    assert.ok(container.querySelector('audio[aria-label="Ambient meditation audio"]'));
    assert.ok(button('Finish meditation'));
    await act(async () => {
      window.history.replaceState({ tab: 'meditation' }, '', '#meditation');
      root.render(<View key="home" availablePractices={[row]} />);
    });
    assert.match(container.textContent!, /Today.s Practice/);
    const hero = container.querySelector<HTMLElement>('.meditation-home-hero');
    assert.ok(hero);
    assert.equal(hero.dataset.intro, 'active');
    assert.ok(hero.querySelector('.meditation-home-lotus[aria-hidden="true"]'));
    assert.equal(hero.querySelector('h1')?.textContent, 'Meditation');
    assert.equal(hero.querySelector('.meditation-home-title p')?.textContent, 'Inner Stillness · Clarity · Balance');
    assert.equal(labeledButton('Browse Stillness meditations'), null, 'Library preview must not use the legacy practice categories');
    assert.equal(container.querySelector('button[aria-label="Browse Unlinked meditations"]'), null);
    assert.match(container.textContent!, /Session recovery is unavailable/);
    assert.doesNotMatch(container.textContent!, /Grow at your own pace/);
    await act(async () => button('View All').click());
    assert.match(container.textContent!, /Meditation Library/);
    await act(async () => {
      window.history.replaceState({ tab: 'meditation', meditationStack: ['home'], meditationScreen: 'home' }, '', '#meditation');
      window.dispatchEvent(new dom.window.PopStateEvent('popstate'));
    });
    assert.equal(container.querySelector('.meditation-home-hero')?.getAttribute('data-intro'), 'complete');
    await act(async () => labeledButton('Open Quiet').click());
    assert.match(container.textContent!, /Meditation · 5 min/);
    const noDuration = normalizeSadhanaPractice({
      ...row,
      id: 'no-duration',
      name: 'Unconfigured practice',
      duration_minutes: null,
      target_type: null,
      target_count: null,
      target_unit: null,
      default_duration_seconds: undefined,
      available_durations_seconds: [],
    })!;
    await act(async () => root.render(<View key="no-duration" initialPractice={noDuration} />));
    assert.match(container.textContent!, /Duration not configured/);
    assert.equal(labeledButton('Meditation duration unavailable').disabled, true);
    await act(async () => button('Timer').click());
    assert.match(container.textContent!, /A timer is unavailable because no duration is configured/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    delete (globalThis as any).__meditationPractices;
    delete (globalThis as any).__meditationCategories;
    delete (globalThis as any).__practiceCatalogue;
    globalThis.fetch = previousFetch;
  }
});
