import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { keepScreenAwake } from '../src/lib/screenWakeLock';

function installBrowser(wakeLock: Pick<WakeLock, 'request'>) {
  const dom = new JSDOM('<html><body></body></html>', { url: 'http://localhost' });
  Object.defineProperty(dom.window.document, 'visibilityState', { value: 'visible', configurable: true });
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'document', { value: dom.window.document, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  Object.defineProperty(dom.window.navigator, 'wakeLock', { value: wakeLock, configurable: true });

  return {
    dom,
    restore() {
      if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
      else delete (globalThis as { document?: Document }).document;
      if (previousNavigator) Object.defineProperty(globalThis, 'navigator', previousNavigator);
      else delete (globalThis as { navigator?: Navigator }).navigator;
      dom.window.close();
    },
  };
}

function makeSentinel(dom: JSDOM) {
  let released = false;
  let releaseCount = 0;
  const target = new dom.window.EventTarget();
  const sentinel = Object.assign(target, {
    type: 'screen',
    release: async () => {
      if (released) return;
      released = true;
      releaseCount++;
      target.dispatchEvent(new dom.window.Event('release'));
    },
  });
  Object.defineProperty(sentinel, 'released', { get: () => released });
  return {
    value: sentinel as unknown as WakeLockSentinel,
    get releaseCount() { return releaseCount; },
  };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test('holds the screen awake while visible, releases on hide and reacquires on return', async () => {
  const sentinels: ReturnType<typeof makeSentinel>[] = [];
  let requests = 0;
  const browser = installBrowser({
    request: async () => {
      requests++;
      const sentinel = makeSentinel(browser.dom);
      sentinels.push(sentinel);
      return sentinel.value;
    },
  });
  try {
    const cleanup = keepScreenAwake();
    await settle();
    assert.equal(requests, 1);

    Object.defineProperty(browser.dom.window.document, 'visibilityState', { value: 'hidden', configurable: true });
    browser.dom.window.document.dispatchEvent(new browser.dom.window.Event('visibilitychange'));
    await settle();
    assert.equal(sentinels[0].releaseCount, 1);

    Object.defineProperty(browser.dom.window.document, 'visibilityState', { value: 'visible', configurable: true });
    browser.dom.window.document.dispatchEvent(new browser.dom.window.Event('visibilitychange'));
    await settle();
    assert.equal(requests, 2);

    cleanup();
    await settle();
    assert.equal(sentinels[1].releaseCount, 1);
    browser.dom.window.document.dispatchEvent(new browser.dom.window.Event('visibilitychange'));
    await settle();
    assert.equal(requests, 2, 'cleanup must prevent future reacquisition');
  } finally {
    browser.restore();
  }
});

test('releases a pending wake lock if the journey unmounts before acquisition finishes', async () => {
  let resolveRequest!: (sentinel: WakeLockSentinel) => void;
  let lateSentinel: ReturnType<typeof makeSentinel> | undefined;
  const browser = installBrowser({
    request: () => new Promise(resolve => { resolveRequest = resolve; }),
  });
  try {
    const cleanup = keepScreenAwake();
    cleanup();
    lateSentinel = makeSentinel(browser.dom);
    resolveRequest(lateSentinel.value);
    await settle();
    assert.equal(lateSentinel.releaseCount, 1);
  } finally {
    browser.restore();
  }
});
