import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

test('Gratitude opens offline, keeps a local reflection through its screens, and shows empty history after restart', async () => {
  const built = await build({
    entryPoints: ['src/components/GratitudeExperience.tsx'],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    packages: 'external',
    plugins: [{
      name: 'gratitude-css',
      setup(builder) {
        builder.onResolve({ filter: /\.css$/ }, args => ({ path: args.path, namespace: 'style' }));
        builder.onLoad({ filter: /.*/, namespace: 'style' }, () => ({ contents: '', loader: 'js' }));
        // Stub out the DB service so the component test stays purely in-memory.
        builder.onResolve({ filter: /gratitudeEntries/ }, args => ({ path: args.path, namespace: 'gratitude-db-stub' }));
        builder.onLoad({ filter: /.*/, namespace: 'gratitude-db-stub' }, () => ({
          contents: [
            'export const getTodayGratitudeEntry = async () => null;',
            'export const getGratitudeHistory = async () => [];',
            'export const saveGratitudeEntry = async (_d, _i) => ({ id: "stub", customer_id: "stub", gratitude_date: _d, entry_one: _i.entry_one, entry_two: _i.entry_two, entry_three: _i.entry_three, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });',
            'export const updateGratitudeEntry = async (_id, _i) => ({ id: _id, customer_id: "stub", gratitude_date: "stub", entry_one: _i.entry_one, entry_two: _i.entry_two, entry_three: _i.entry_three, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });',
            'export const deleteGratitudeEntry = async () => {};',
          ].join('\n'),
          loader: 'js',
        }));
      },
    }],
  });
  const bundle = built.outputFiles[0].text;
  assert.equal(bundle.includes('fetchActiveSadhanaPractices'), false);
  assert.equal(bundle.includes('practiceSessionStore'), false);

  const module = { exports: {} as Record<string, unknown> };
  new Function('require', 'module', 'exports', bundle)(
    createRequire(import.meta.url),
    module,
    module.exports,
  );
  const Experience = (module.exports as { GratitudeExperience: React.ComponentType<{
    onClose: () => void;
  }> }).GratitudeExperience;
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const container = document.getElementById('root')!;
  let root = createRoot(container);
  const button = (label: string | RegExp) => Array.from(container.querySelectorAll('button'))
    .find(item => typeof label === 'string' ? item.textContent?.trim() === label : label.test(item.textContent ?? ''))!;
  const writeAnswer = async (value: string) => {
    const field = container.querySelector<HTMLTextAreaElement>('#gratitude-answer')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')?.set?.call(field, value);
      field.dispatchEvent(new dom.window.InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
      field.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
  };

  try {
    await act(async () => root.render(<Experience onClose={() => undefined} />));
    assert.ok(container.querySelector('img[src="/lot1.webp"]'));
    assert.ok(container.querySelector('.gratitude-home-hero h1[aria-label="Gratitude"]'));
    assert.ok(container.querySelector('.gratitude-home-hero .gratitude-home-subtitle'));
    assert.ok(container.querySelector('.gratitude-home-hero button[aria-label="Close gratitude"]'));
    assert.equal(container.querySelector('.gratitude-home-logo'), null);
    assert.match(container.textContent ?? '', /Today's Prompt/);
    assert.ok(button('Start Today’s Gratitude'));
    assert.doesNotMatch(container.textContent ?? '', /Gratitude is resting|not available right now|Try again/i);

    await act(async () => button('My Reflections').click());
    assert.match(container.textContent ?? '', /Your reflections will appear here after you complete one/);
    await act(async () => button('All Reflections').click());
    assert.ok(container.querySelector('img[src="/lot2.webp"]'));
    assert.match(container.textContent ?? '', /No reflections found/);
    await act(async () => button('Overview').click());
    assert.match(container.textContent ?? '', /Your personal insights will appear after you complete a reflection/);
    assert.equal(container.querySelectorAll('.gratitude-metrics').length, 0);
    await act(async () => button('Themes').click());
    assert.match(container.textContent ?? '', /Self-appreciation/);
    await act(async () => button(/Back to reflection history/).click());
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Go back"]')!.click());

    await act(async () => button('Start Today’s Gratitude').click());
    await act(async () => button('Begin Writing').click());
    assert.match(container.textContent ?? '', /What are three things you are grateful for today/);
    assert.match(container.textContent ?? '', /1 of 3/);
    assert.match(container.textContent ?? '', /0\/500/);
    const firstQuestionSection = container.querySelector('.gratitude-writing-body');
    await act(async () => button('Next').click());
    assert.match(container.textContent ?? '', /Please add your reflection before continuing/);

    await writeAnswer('A peaceful morning and a warm meal.');
    assert.strictEqual(container.querySelector('.gratitude-writing-body'), firstQuestionSection);
    await act(async () => button('Next').click());
    assert.match(container.textContent ?? '', /Who made a positive difference in your life today/);
    assert.notStrictEqual(container.querySelector('.gratitude-writing-body'), firstQuestionSection);
    await writeAnswer('My sister, who always listens.');
    await act(async () => button('Back').click());
    assert.equal(container.querySelector<HTMLTextAreaElement>('#gratitude-answer')?.value, 'A peaceful morning and a warm meal.');
    await act(async () => button('Next').click());
    assert.equal(container.querySelector<HTMLTextAreaElement>('#gratitude-answer')?.value, 'My sister, who always listens.');
    await act(async () => button('Next').click());
    assert.match(container.textContent ?? '', /What is one thing you appreciate about yourself/);
    await writeAnswer('I appreciate that I keep trying.');
    await act(async () => button('Save Reflection').click());

    assert.equal(container.querySelector('[data-stage="loading"]')?.getAttribute('role'), 'status');
    assert.doesNotMatch(container.textContent ?? '', /Gratitude Completed/);
    assert.equal(container.querySelector('img[src="/lot1.webp"]'), null);
    assert.equal(container.querySelector('.gratitude-completion-flower'), null);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1000)); });
    assert.ok(container.querySelector('[data-stage="circle-complete"]'));
    assert.equal(container.querySelector('.gratitude-completion-tick'), null);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 650)); });
    assert.ok(container.querySelector('[data-stage="tick"] .gratitude-completion-tick'));
    assert.doesNotMatch(container.textContent ?? '', /Gratitude Completed/);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 700)); });
    assert.ok(container.querySelector('[aria-label="Gratitude completed"]'));
    assert.match(container.textContent ?? '', /Gratitude Completed/);
    assert.match(container.textContent ?? '', /Thank you for taking a quiet moment/);
    assert.doesNotMatch(container.textContent ?? '', /\b(?:streak|XP|points|reward)\b/i);
    await act(async () => button('View My Reflection').click());
    assert.match(container.textContent ?? '', /A peaceful morning and a warm meal/);
    assert.match(container.textContent ?? '', /My sister, who always listens/);
    assert.match(container.textContent ?? '', /I appreciate that I keep trying/);

    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Go back"]')!.click());
    await act(async () => button('Return to Gratitude').click());
    await act(async () => button('My Reflections').click());
    const dayButton = container.querySelector<HTMLButtonElement>('button[aria-label*="reflection saved"]')!;
    assert.ok(dayButton);
    await act(async () => dayButton.click());
    await act(async () => button('View reflection').click());
    assert.match(container.textContent ?? '', /A peaceful morning and a warm meal/);
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Go back"]')!.click());
    await act(async () => button('All Reflections').click());
    assert.ok(container.querySelector('img[src="/lot2.webp"]'));
    assert.match(container.textContent ?? '', /A peaceful morning and a warm meal/);
    await act(async () => button('Overview').click());
    assert.match(container.textContent ?? '', /All Reflections/);
    assert.equal(container.querySelector('[aria-label="Gratitude Practice"]')?.getAttribute('aria-valuenow'), '100');
    assert.equal(container.querySelector('[aria-label="Consistency"]')?.getAttribute('aria-valuenow'), '33');
    assert.equal(container.querySelector('[aria-label="Self Awareness"]')?.getAttribute('aria-valuenow'), '100');
    await act(async () => button('Themes').click());
    assert.match(container.textContent ?? '', /Everyday blessings/);
    assert.match(container.textContent ?? '', /Self-appreciation/);

    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<Experience onClose={() => undefined} />));
    await act(async () => button('My Reflections').click());
    assert.match(container.textContent ?? '', /Your reflections will appear here after you complete one/);
    assert.doesNotMatch(container.textContent ?? '', /A peaceful morning and a warm meal/);
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Go back"]')!.click());

    Object.defineProperty(dom.window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: true }),
    });
    await act(async () => button('Start Today’s Gratitude').click());
    await act(async () => button('Begin Writing').click());
    await writeAnswer('A kind moment.');
    await act(async () => button('Next').click());
    await writeAnswer('A caring friend.');
    await act(async () => button('Next').click());
    await writeAnswer('My patience.');
    await act(async () => button('Save Reflection').click());
    assert.ok(container.querySelector('[aria-label="Gratitude completed"]'));
    assert.equal(container.querySelector('[aria-label="Completing gratitude"]'), null);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
