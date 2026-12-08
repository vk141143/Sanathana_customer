import assert from 'node:assert/strict';
import { test } from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { ExitConfirmationDialog } from '../src/components/ExitConfirmationDialog';

test('exit confirmation supports cancel, outside dismissal, and explicit native exit action', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const container = document.getElementById('root')!;
  const root = createRoot(container);
  let cancelled = 0;
  let nativeExitCalls = 0;
  const render = async () => act(async () => root.render(
    <ExitConfirmationDialog onCancel={() => { cancelled++; }} onExit={() => { nativeExitCalls++; }} />
  ));

  try {
    await render();
    assert.equal(container.querySelector('[role="alertdialog"]') !== null, true);
    assert.equal(container.textContent?.includes('Exit Harived?'), true);

    await act(async () => {
      Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Cancel')!.click();
    });
    assert.equal(cancelled, 1);
    assert.equal(nativeExitCalls, 0);

    await act(async () => {
      Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Exit')!.click();
    });
    assert.equal(nativeExitCalls, 1);

    await act(async () => {
      container.firstElementChild!.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }));
    });
    assert.equal(cancelled, 2);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  }
});
