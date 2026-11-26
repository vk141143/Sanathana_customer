import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';

test('progress analytics live on My Progress, with the practice catalogue kept separate', async () => {
  (globalThis as typeof globalThis & { React?: typeof React }).React = React;
  const compiled = await build({
    entryPoints: ['src/components/SadhanaTracker.tsx'],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    packages: 'external',
    plugins: [{
      name: 'sadhana-tracker-test-services',
      setup(builder) {
        builder.onResolve({ filter: /^(motion\/react|.*\/SadhanaPracticesView|.*\/JourneyView|.*\/useProgressData|.*\/useSadhanaOverview|.*\/overview|.*\/SadhanaProgressEngine|.*\/SadhanaVisuals|.*\/UnifiedSadhanaContext|.*\/UnifiedProgress|.*\/CustomerXpPanel|.*\/XpProgressPanel|.*\/customerXp|.*\/practiceCatalog)$/ }, args => ({
          path: args.path,
          namespace: 'fixture',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => {
          if (args.path === 'motion/react') return {
            contents: `export const MotionConfig = ({children}) => children;
              export const motion = {div: 'div'};
              export const useReducedMotion = () => true;
              export const useScroll = () => ({scrollY: 0});
              export const useTransform = () => 0;`,
            loader: 'js',
          };
          if (args.path.endsWith('/SadhanaPracticesView')) return {
            contents: `export const SadhanaPracticesView = ({dashboardIntro, focusCategory}) =>
              globalThis.React.createElement('div', {id: 'sadhana-practice-catalogue', 'data-focus-category': focusCategory || ''},
                dashboardIntro, globalThis.React.createElement('section', null, 'Practice catalogue'));`,
            loader: 'js',
          };
          if (args.path.endsWith('/JourneyView')) return {
            contents: `export const JourneyView = ({analytics}) => analytics;`,
            loader: 'js',
          };
          if (args.path.endsWith('/useProgressData')) return {
            contents: `export const useProgressData = () => ({summary: {status:'unavailable'}, today: {status:'unavailable'}, week: {status:'unavailable'}, distribution: {status:'unavailable'}});`, loader: 'js',
          };
          if (args.path.endsWith('/useSadhanaOverview')) return {
            contents: `export const useSadhanaOverview = () => ({
              uid: 'customer', progress: null,
              meditation: {sessions: [], progress: null},
              chant: {sessions: [], stats: [], totals: {sessions: 0, repetitions: 0}},
              practiceHistory: {
                japa: {sessions: [{id: 'japa-1', firebase_uid: 'customer', practice_id: 'japa', category: 'japa',
                  status: 'completed', started_at: new Date().toISOString(), completed_at: new Date().toISOString(),
                  elapsed_seconds: 300, repetition_count: 108, mala_count: 1, submitted_entries: 0,
                  audio_progress_seconds: 0, audio_completed: false, manually_completed: false,
                  scripture_reference: null, reading_progress: null}], hasMore: false},
                mantra: {sessions: [], hasMore: false}, gratitude: {sessions: [], hasMore: false},
                scripture_reading: {sessions: [], hasMore: false}
              },
              practiceHistoryStatus: {japa: 'available', mantra: 'available', gratitude: 'available', scripture_reading: 'available'},
              loading: false, errors: [], refresh: () => {}
            });`,
            loader: 'js',
          };
          if (args.path.endsWith('/overview')) return {
            contents: `export const currentSnapshot = () => null;
              export const currentStreak = () => null;
              export const engineDay = () => '2026-11-12';
              export const streakFromDates = () => 0;`,
            loader: 'js',
          };
          if (args.path.endsWith('/SadhanaProgressEngine')) return {
            contents: `export const calculateDailyProgress = () => ({totalPercent: 0});`,
            loader: 'js',
          };
          if (args.path.endsWith('/SadhanaVisuals')) return {
            contents: `export const DailyCompletionRing = () => null;
              export const SadhanaLevelCard = ({xp}) => globalThis.React.createElement('div', {'data-xp': xp ?? 'unavailable'}, xp === null ? 'XP unavailable' : xp);
              export const SadhanaStreaks = () => null;`,
            loader: 'js',
          };
          if (args.path.endsWith('/UnifiedSadhanaContext')) return {
            contents: `export const useUnifiedSadhana = () => ({
              client: {configured: false}, snapshot: null, status: 'blocked',
              submissions: {}, presentations: [], presentationError: null
            });`,
            loader: 'js',
          };
          if (args.path.endsWith('/UnifiedProgress')) return {
            contents: `export const ConfirmedOverview = () => null;
              export const IntegrationNotice = () => null;`,
            loader: 'js',
          };
          if (args.path.endsWith('/CustomerXpPanel')) return {
            contents: `export const CustomerXpPanel = () => null;`,
            loader: 'js',
          };
          if (args.path.endsWith('/XpProgressPanel')) return {
            contents: `export const XpProgressPanel = () => null;`,
            loader: 'js',
          };
          if (args.path.endsWith('/customerXp')) return {
            contents: `export const customerXpEnabled = false;`,
            loader: 'js',
          };
          return {
            contents: `export const fetchActiveSadhanaPractices = async () => [];
              export const getPracticeTarget = () => null;`,
            loader: 'js',
          };
        });
      },
    }],
  });
  const module = { exports: {} as Record<string, unknown> };
  new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(
    createRequire(import.meta.url),
    module,
    module.exports,
  );
  const Tracker = (module.exports as { SadhanaTracker: React.ComponentType<Record<string, unknown>> }).SadhanaTracker;
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  let scrollBehavior: ScrollBehavior | undefined;
  Object.assign(dom.window.HTMLElement.prototype, { scrollIntoView: (options?: ScrollIntoViewOptions) => { scrollBehavior = options?.behavior; } });
  const container = document.getElementById('root')!;
  const root = createRoot(container);
  try {
    await act(async () => root.render(React.createElement(Tracker, {
      user: { name: 'Devotee', bookmarks: [], gratitudeLogs: [], booksRead: 0 },
      tasks: [],
      onToggleTask: () => undefined,
      onOpenGratitudeModal: () => undefined,
      onOpenChantingModal: () => undefined,
      onOpenAddTaskModal: () => undefined,
      streakDays: 0,
      onTabChange: () => undefined,
    })));
    assert.match(container.textContent ?? '', /Welcome, Devotee/);
    assert.match(container.textContent ?? '', /Practice catalogue/);
    assert.equal(container.querySelectorAll('.sadhana-category-card').length, 0, 'practice page does not contain progress analytics');
    const progressButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find(button => button.textContent?.includes('My Progress'));
    assert.ok(progressButton, 'My Progress shortcut exists');
    await act(async () => progressButton.click());
    assert.equal(dom.window.location.hash, '#sadhana?view=progress');
    assert.equal(dom.window.history.state?.sadhanaView, 'progress');
    assert.doesNotMatch(container.textContent ?? '', /Practice catalogue/);
    const categories = ['Meditation', 'Japa', 'Mantra', 'Gratitude', 'Scripture Reading'];
    assert.equal(container.querySelectorAll('.sadhana-category-card').length, categories.length);
    const japaCard = Array.from(container.querySelectorAll<HTMLElement>('.sadhana-category-card'))
      .find(card => card.textContent?.includes('Japa'));
    assert.match(japaCard?.textContent ?? '', /108/);
    assert.match(japaCard?.textContent ?? '', /repetitions today/);
    for (const category of categories) assert.ok(Array.from(container.querySelectorAll('.sadhana-category-card')).some(card => card.textContent?.includes(category)));
    assert.equal(container.querySelectorAll('.journey-streaks').length, 1);
    assert.equal(container.querySelectorAll('.journey-achievements').length, 1);
    assert.doesNotMatch(container.textContent ?? '', /Streak source|gateway|Session history unavailable|XP is not assigned/);
    const weekly = container.querySelector<HTMLButtonElement>('[role="tab"]:nth-child(2)')!;
    await act(async () => weekly.click());
    assert.match(container.textContent ?? '', /Weekly activity/);
    assert.equal(container.querySelectorAll('.sadhana-category-card').length, 5);
    assert.equal(container.querySelectorAll('.journey-streaks').length, 0);
    const monthly = container.querySelector<HTMLButtonElement>('[role="tab"]:nth-child(3)')!;
    await act(async () => monthly.click());
    assert.ok(container.querySelector('.journey-heatmap'));
    assert.equal(container.querySelectorAll('.journey-streaks').length, 1);
    const heading = container.querySelector('.sadhana-chart-header h2')?.textContent;
    assert.ok(container.querySelector<HTMLButtonElement>('[aria-label="Next month"]')?.disabled);
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Previous month"]')!.click());
    assert.notEqual(container.querySelector('.sadhana-chart-header h2')?.textContent, heading);
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Next month"]')!.click());
    assert.equal(container.querySelector('.sadhana-chart-header h2')?.textContent, heading);
    await act(async () => container.querySelector<HTMLButtonElement>('[role="tab"]')!.click());
    assert.match(container.querySelector('[role="tabpanel"]')?.getAttribute('aria-label') ?? '', /daily/);
    assert.equal(scrollBehavior, undefined);

  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    delete (globalThis as typeof globalThis & { React?: typeof React }).React;
  }
});
