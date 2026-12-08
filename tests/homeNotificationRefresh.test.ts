import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import {
  HOME_NOTIFICATION_REFRESH_INTERVAL_MS,
  startHomeNotificationRefresh,
} from '../src/lib/homeNotificationRefresh';

function tick(): Promise<void> {
  return new Promise(resolve => setImmediate(resolve));
}

test('Home unread refreshes deduplicate mount, visibility, and polling triggers', async () => {
  const dom = new JSDOM('');
  let visibility: DocumentVisibilityState = 'visible';
  Object.defineProperty(dom.window.document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });

  let intervalCallback: (() => void) | null = null;
  let clearedInterval: number | null = null;
  const environment = {
    document: dom.window.document,
    setInterval(callback: () => void, delay: number) {
      assert.equal(delay, HOME_NOTIFICATION_REFRESH_INTERVAL_MS);
      intervalCallback = callback;
      return 17;
    },
    clearInterval(id: number) { clearedInterval = id; },
  };
  const resolvers: Array<(count: number) => void> = [];
  const counts: number[] = [];
  let requests = 0;
  let activeRequests = 0;
  let maxActiveRequests = 0;
  const refresh = () => {
    requests += 1;
    activeRequests += 1;
    maxActiveRequests = Math.max(maxActiveRequests, activeRequests);
    return new Promise<number>(resolve => {
      resolvers.push(count => {
        activeRequests -= 1;
        resolve(count);
      });
    });
  };
  const stop = startHomeNotificationRefresh(
    refresh,
    count => counts.push(count),
    error => { throw error; },
    environment,
  );
  const dispatchVisibility = (state: DocumentVisibilityState) => {
    visibility = state;
    dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));
  };

  try {
    await tick();
    assert.equal(requests, 1, 'mount starts the initial refresh');

    dispatchVisibility('visible');
    intervalCallback?.();
    await tick();
    assert.equal(requests, 1, 'overlapping triggers share the active refresh');
    resolvers.shift()?.(4);
    await tick();
    assert.deepEqual(counts, [4]);

    dispatchVisibility('hidden');
    await tick();
    assert.equal(requests, 1, 'hidden visibility does not refresh');

    dispatchVisibility('visible');
    await tick();
    assert.equal(requests, 2, 'visibility restoration refreshes');
    resolvers.shift()?.(3);
    await tick();

    intervalCallback?.();
    await tick();
    assert.equal(requests, 3, 'polling refreshes after the previous request completes');
    resolvers.shift()?.(2);
    await tick();

    assert.deepEqual(counts, [4, 3, 2]);
    assert.equal(maxActiveRequests, 1);
    stop();
    assert.equal(clearedInterval, 17);
    dispatchVisibility('visible');
    intervalCallback?.();
    await tick();
    assert.equal(requests, 3, 'cleanup removes future refreshes');
  } finally {
    stop();
    dom.window.close();
  }
});

test('Home ignores a notification result that becomes stale after unmount', async () => {
  const dom = new JSDOM('');
  let resolveRequest!: (count: number) => void;
  let countUpdates = 0;
  const stop = startHomeNotificationRefresh(
    () => new Promise<number>(resolve => { resolveRequest = resolve; }),
    () => { countUpdates += 1; },
    error => { throw error; },
    {
      document: dom.window.document,
      setInterval: () => 1,
      clearInterval: () => undefined,
    },
  );

  try {
    await tick();
    stop();
    resolveRequest(9);
    await tick();
    assert.equal(countUpdates, 0);
  } finally {
    stop();
    dom.window.close();
  }
});
