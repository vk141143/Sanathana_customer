import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';

async function loadDashboard() {
  (globalThis as typeof globalThis & { React?: typeof React }).React = React;
  const compiled = await build({
    entryPoints: ['src/components/sadhana/ProgressDashboard.tsx'],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    packages: 'external',
    define: { 'import.meta.env.DEV': 'false' },
    plugins: [{
      name: 'progress-dashboard-test-services',
      setup(builder) {
        builder.onResolve({ filter: /^(firebase\/auth|.*\/lib\/firebase|.*\/services\/customerXp|.*\.css)$/ }, args => ({
          path: args.path,
          namespace: 'fixture',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => {
          if (args.path === 'firebase/auth') return {
            contents: 'export const onAuthStateChanged = (_auth, listener) => { listener(globalThis.__progressUser ?? null); return () => {}; };',
            loader: 'js',
          };
          if (args.path.endsWith('/lib/firebase')) return { contents: 'export const auth = {};', loader: 'js' };
          if (args.path.endsWith('/customerXp')) return {
            contents: 'const fixture = () => globalThis.__progressFixture; export const customerXpEnabled = true; export const customerXp = { summary: () => fixture().summary(), customerReport: q => fixture().report(q), diagnostic: async () => ({}) };',
            loader: 'js',
          };
          return { contents: '', loader: 'js' };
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
  return module.exports as Record<string, React.ComponentType<Record<string, unknown>>>;
}

test('premium progress dashboard defaults to Daily and keeps XP unavailable when no account data exists', async () => {
  const components = await loadDashboard();
  const Dashboard = components.ProgressDashboard;
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.getElementById('root')!;
  const root = createRoot(container);
  try {
    const analytics = React.createElement('section', null, 'Legacy analytics');
    await act(async () => root.render(React.createElement(Dashboard, { onBack: () => undefined, analytics, period: 'daily' })));
    for (const heading of ['Keep the sacred flame', 'DAY STREAKS', 'Your progress', 'Practice summary', "Today's completion"]) {
      assert.ok(container.textContent?.includes(heading), `${heading} remains visible`);
    }
    assert.match(container.querySelector('#progress-tab-daily')?.getAttribute('aria-selected') ?? '', /true/);
    assert.ok(container.querySelector('.premium-streak-row button'));
    assert.doesNotMatch(container.textContent ?? '', /Legacy analytics|0 XP/);
    await act(async () => { container.querySelector<HTMLButtonElement>('#progress-tab-weekly')?.click(); });
    assert.match(container.querySelector('#progress-tab-weekly')?.getAttribute('aria-selected') ?? '', /true/);
    assert.match(container.textContent ?? '', /Weekly activity is unavailable/);
    await act(async () => { container.querySelector<HTMLButtonElement>('#progress-tab-monthly')?.click(); });
    assert.match(container.querySelector('#progress-tab-monthly')?.getAttribute('aria-selected') ?? '', /true/);
    assert.match(container.textContent ?? '', /Monthly activity is unavailable/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    delete (globalThis as typeof globalThis & { React?: typeof React }).React;
  }
});

test('confirmed XP, verified streaks and the three period views use only returned data', async () => {
  const rows = [
    { local_date: '2026-11-17', meditation: false, japa: true, mantra: false, gratitude: false, scripture_reading: true, completion: 35, complete: false },
    { local_date: '2026-11-18', meditation: true, japa: true, mantra: true, gratitude: false, scripture_reading: false, completion: 90, complete: true },
  ];
  const transactions = [
    { id: 'award-1', kind: 'award', category: 'japa', xp_amount: 10, created_at: '2026-11-17T10:00:00Z', local_date: '2026-11-17', source_kind: 'chant_session', source_id: 'session-1' },
    { id: 'award-2', kind: 'award', category: 'meditation', xp_amount: 12, created_at: '2026-11-18T10:00:00Z', local_date: '2026-11-18', source_kind: 'meditation_session', source_id: 'session-2' },
  ];
  const report = async (query: { from: string; through: string }) => {
    const filteredRows = rows.filter(row => row.local_date >= query.from && row.local_date <= query.through);
    const filteredTransactions = transactions.filter(row => row.local_date >= query.from && row.local_date <= query.through);
    const xp = filteredTransactions.reduce((sum, item) => sum + item.xp_amount, 0);
    const currentDay = query.from === '2026-11-18' && query.through === '2026-11-18';
    const weekReport = query.from === '2026-11-16';
    return {
      available: true,
      transactionCount: filteredTransactions.length,
      historyStartDate: '2026-11-17',
      todayXp: currentDay ? xp : undefined,
      weekXp: weekReport ? xp : undefined,
      monthXp: !currentDay && !weekReport ? xp : undefined,
      activityXp: [
        { category: 'meditation', xp: 12 },
        { category: 'japa', xp: 10 },
        { category: 'mantra', xp: 0 },
        { category: 'gratitude', xp: 0 },
        { category: 'scripture_reading', xp: 0 },
      ],
      daily: filteredRows,
      transactions: filteredTransactions,
    };
  };
  (globalThis as typeof globalThis & { __progressUser?: unknown; __progressFixture?: unknown }).__progressUser = { uid: 'firebase-test' };
  (globalThis as typeof globalThis & { __progressFixture?: unknown }).__progressFixture = {
    summary: async () => ({
      available: true,
      asOf: '2026-11-18T12:00:00Z',
      timezone: 'UTC',
      totalXp: 250,
      level: { number: 2, name: 'Sacred Garden', nextName: 'Lotus Courtyard', remainingXp: 50, progressPercent: 60 },
      daily: { date: '2026-11-18', completionPercent: 90, complete: true, meditation: true, japa: true, mantra: true, gratitude: false },
      streaks: [
        { category: 'sadhana', current: 2, longest: 4 },
        { category: 'meditation', current: 3, longest: 3 },
        { category: 'japa', current: 1, longest: 2 },
        { category: 'gratitude', current: 0, longest: 1 },
      ],
    }),
    report,
  };
  const components = await loadDashboard();
  const Dashboard = components.ProgressDashboard;
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.getElementById('root')!;
  const root = createRoot(container);
  try {
    await act(async () => root.render(React.createElement(Dashboard, { onBack: () => undefined })));
    await act(async () => new Promise(resolve => setTimeout(resolve, 0)));
    assert.match(container.textContent ?? '', /250/);
    assert.match(container.textContent ?? '', /Sacred Garden/);
    assert.match(container.textContent ?? '', /Lotus Courtyard · 300 XP required/);
    assert.ok(container.querySelector('.premium-streak-row button[aria-pressed="true"]'));
    assert.match(container.textContent ?? '', /3 \/ 4/);
    assert.match(container.textContent ?? '', /Scripture Reading/);
    assert.match(container.textContent ?? '', /separate from weighted Sadhana/);

    await act(async () => { container.querySelectorAll<HTMLButtonElement>('.premium-streak-row button')[1].click(); });
    assert.match(container.querySelector('#selected-practice-detail')?.textContent ?? '', /Japa/);
    await act(async () => { container.querySelector<HTMLButtonElement>('#progress-tab-weekly')?.click(); });
    assert.match(container.textContent ?? '', /Weekly XP22/);
    assert.match(container.textContent ?? '', /Average daily completion/);
    await act(async () => { container.querySelector<HTMLButtonElement>('#progress-tab-monthly')?.click(); });
    assert.match(container.textContent ?? '', /Practice calendar/);
    assert.match(container.textContent ?? '', /Monthly completion/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    delete (globalThis as typeof globalThis & { React?: typeof React }).React;
    delete (globalThis as typeof globalThis & { __progressUser?: unknown }).__progressUser;
    delete (globalThis as typeof globalThis & { __progressFixture?: unknown }).__progressFixture;
  }
});

test('weekly section has an honest empty state and renders confirmed values when present', async () => {
  const components = await loadDashboard();
  const Weekly = components.WeeklyProgressChart;
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.getElementById('root')!;
  const root = createRoot(container);
  try {
    await act(async () => root.render(React.createElement(Weekly, { state: { status: 'loading' }, currentDate: null, onRetry: () => undefined })));
    assert.match(container.textContent ?? '', /Gathering confirmed progress/);
    await act(async () => root.render(React.createElement(Weekly, { state: { status: 'error', message: 'Network unavailable' }, currentDate: null, onRetry: () => undefined })));
    assert.match(container.textContent ?? '', /Network unavailable/);
    assert.ok(container.querySelector('button'));
    const empty = { status: 'ready', data: { available: true, weekXp: 0, daily: [], transactions: [] } };
    await act(async () => root.render(React.createElement(Weekly, { state: empty, currentDate: '2026-11-18', onRetry: () => undefined })));
    assert.match(container.textContent ?? '', /No weekly activity data yet/);
    const populated = {
      status: 'ready',
      data: {
        available: true,
        weekXp: 12,
        daily: [{ local_date: '2026-11-16', meditation: true, japa: false, mantra: false, gratitude: false, scripture_reading: false, completion: 35, complete: false }],
        transactions: [{ id: 'award-1', kind: 'award', category: 'meditation', xp_amount: 12, created_at: '2026-11-16T10:00:00Z', local_date: '2026-11-16', source_kind: 'meditation_session', source_id: 'session-1' }],
      },
    };
    await act(async () => root.render(React.createElement(Weekly, { state: populated, currentDate: '2026-11-18', onRetry: () => undefined })));
    assert.match(container.textContent ?? '', /12 XP this week/);
    assert.match(container.textContent ?? '', /Mon/);
    assert.doesNotMatch(container.textContent ?? '', /No weekly activity data yet/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    delete (globalThis as typeof globalThis & { React?: typeof React }).React;
  }
});

test('today practice cards use saved completion flags and reported XP only', async () => {
  const components = await loadDashboard();
  const Today = components.TodaysSadhana;
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.getElementById('root')!;
  const root = createRoot(container);
  try {
    const summary = {
      status: 'ready',
      data: {
        available: true,
        totalXp: 234,
        level: { number: 2, name: 'Sacred Garden', nextName: 'Lotus Courtyard', remainingXp: 66, progressPercent: 78 },
        daily: { date: '2026-11-18', completionPercent: 35, complete: false, meditation: true, japa: false, mantra: false, gratitude: false },
      },
    };
    const report = { status: 'ready', data: { available: true, activityXp: [{ category: 'meditation', xp: 10 }] } };
    await act(async () => root.render(React.createElement(Today, { summary, report, onRetry: () => undefined })));
    assert.match(container.textContent ?? '', /Meditation/);
    assert.match(container.textContent ?? '', /10 XP confirmed today/);
    assert.match(container.textContent ?? '', /Not yet confirmed/);
    assert.match(container.textContent ?? '', /35% complete/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    delete (globalThis as typeof globalThis & { React?: typeof React }).React;
  }
});
