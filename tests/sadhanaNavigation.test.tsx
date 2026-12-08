import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { normalizeSadhanaPractice } from '../src/services/sadhana/practiceCatalog';

test('Sadhana category navigation opens the selected Admin Meditation practice', async () => {
  const practice = normalizeSadhanaPractice({
    id: 'admin-meditation',
    name: 'Quiet breathing',
    slug: 'quiet-breathing',
    category: 'meditation',
    is_active: true,
    archived_at: null,
    category_config: { meditation_style: 'breathing' },
  })!;
  (globalThis as typeof globalThis & { React?: typeof React }).React = React;
  (globalThis as typeof globalThis & { __sadhanaNavigationPractices?: unknown[] }).__sadhanaNavigationPractices = [practice];
  const compiled = await build({
    entryPoints: ['src/components/SadhanaPracticesView.tsx'],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    packages: 'external',
    plugins: [{
      name: 'sadhana-navigation-test-services',
      setup(builder) {
        builder.onResolve({ filter: /^(firebase\/auth|.*\/lib\/firebase|.*\/lib\/supabase|.*\/lib\/auth|.*\/ScriptureReader|.*\/MeditationView|.*\/SadhanaPracticeCard|.*\/JapaMalaVisualization|.*\/practiceReading|.*\/practiceSessions|.*\/practiceCatalog|.*\/SadhanaVisuals)$/ }, args => ({
          path: args.path,
          namespace: 'fixture',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => {
          if (args.path === 'firebase/auth') return {
            contents: 'export const onAuthStateChanged = (_, listener) => { listener({uid:"customer"}); return () => {}; };',
            loader: 'js',
          };
          if (args.path.endsWith('/lib/firebase')) return { contents: 'export const auth = {};', loader: 'js' };
          if (args.path.endsWith('/lib/supabase')) return {
            contents: 'export const supabase = { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };',
            loader: 'js',
          };
          if (args.path.endsWith('/lib/auth')) return {
            contents: 'export const resolveCanonicalCustomer = async () => ({ customerId: "customer", legacyFirebaseUid: null });',
            loader: 'js',
          };
          if (args.path.endsWith('/MeditationView')) return {
            contents: "export const MeditationView = ({initialPractice}) => globalThis.React.createElement('div', {'data-practice-id': initialPractice.id}, initialPractice.name);",
            loader: 'js',
          };
          if (args.path.endsWith('/SadhanaPracticeCard')) return {
            contents: "export const SadhanaPracticeCard = ({practice,onOpen}) => globalThis.React.createElement('button', {onClick:onOpen}, practice.name);",
            loader: 'js',
          };
          if (args.path.endsWith('/practiceCatalog')) return {
            contents: `export const PRACTICE_CATEGORIES=['meditation','japa','mantra','gratitude','scripture_reading'];
              export const fetchActiveSadhanaPractices=async()=>globalThis.__sadhanaNavigationPractices;
            export const groupPracticesByCategory=(items)=>Object.fromEntries(PRACTICE_CATEGORIES.map(category=>[category,items.filter(item=>item.category===category)]));
            export const getPracticePresentation=()=>({});
            export const getPracticeCoverImage=()=>null;
            export const getPracticeTarget=()=>null;
            export const getRepetitionTarget=()=>null;
            export const isCounterEnabled=()=>false;
            export const isMalaCounterEnabled=()=>false;
            export const isPracticeComplete=()=>false;`,
            loader: 'js',
          };
          return { contents: 'export const ScriptureReader = () => null; export const JapaMalaVisualization = () => null; export const resolvePracticeReading = async () => null; export const practiceSessionStore = {}; export const restorePracticeProgress = () => ({}); export const practiceImages = {};', loader: 'js' };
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
  const View = (module.exports as { SadhanaPracticesView: React.ComponentType<Record<string, unknown>> }).SadhanaPracticesView;
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  dom.window.scrollTo = () => {};
  const container = document.getElementById('root')!;
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(React.createElement(View, {
        onBack: () => undefined,
        onTabChange: () => undefined,
      }));
    });
    const meditationButton = Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent === 'Quiet breathing');
    assert.ok(meditationButton);
    await act(async () => meditationButton.click());
    assert.equal(container.querySelector('[data-practice-id="admin-meditation"]')?.textContent, 'Quiet breathing');
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    delete (globalThis as typeof globalThis & { __sadhanaNavigationPractices?: unknown[] }).__sadhanaNavigationPractices;
    delete (globalThis as typeof globalThis & { React?: typeof React }).React;
  }
});
