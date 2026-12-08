import assert from 'node:assert/strict';
import { test } from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import {
  HOME_HERO_FRAME_DURATION_MS,
  HOME_HERO_FRAME_SOURCES,
  HOME_HERO_PRELOAD_WINDOW,
  HomeHeroFrameLoader,
  HomeHeroSequence,
} from '../src/components/HomeHeroSequence';

class FakeImage {
  static instances: FakeImage[] = [];
  static failingSources = new Set<string>();
  static activeDecodes = 0;
  static maxActiveDecodes = 0;
  complete = false;
  naturalWidth = 720;
  decoding = '';
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private source = '';
  private pending = false;
  private resolveDecode: (() => void) | null = null;

  constructor() {
    FakeImage.instances.push(this);
  }

  set src(value: string) {
    this.source = value;
  }

  get src(): string {
    return this.source;
  }

  decode(): Promise<void> {
    if (FakeImage.failingSources.has(this.source)) {
      return Promise.reject(new Error('Frame failed to load.'));
    }

    this.pending = true;
    FakeImage.activeDecodes += 1;
    FakeImage.maxActiveDecodes = Math.max(FakeImage.maxActiveDecodes, FakeImage.activeDecodes);
    return new Promise<void>(resolve => {
      this.resolveDecode = () => {
        this.finishPending();
        this.complete = true;
        resolve();
      };
    });
  }

  finishDecode(): void {
    this.resolveDecode?.();
  }

  removeAttribute(name: string): void {
    if (name !== 'src') return;
    this.source = '';
    this.finishPending();
  }

  private finishPending(): void {
    if (!this.pending) return;
    this.pending = false;
    FakeImage.activeDecodes -= 1;
  }
}

function createBrowser(reducedMotion = false) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    Image: globalThis.Image,
    reactAct: (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT,
  };
  let nextFrameId = 0;
  const animationFrames = new Map<number, FrameRequestCallback>();
  const mediaQuery = {
    matches: reducedMotion,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  Object.defineProperty(dom.window, 'matchMedia', { value: () => mediaQuery });
  Object.defineProperty(dom.window, 'requestAnimationFrame', {
    value: (callback: FrameRequestCallback) => {
      const id = ++nextFrameId;
      animationFrames.set(id, callback);
      return id;
    },
  });
  Object.defineProperty(dom.window, 'cancelAnimationFrame', {
    value: (id: number) => animationFrames.delete(id),
  });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    Image: FakeImage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  FakeImage.instances = [];
  FakeImage.failingSources = new Set();
  FakeImage.activeDecodes = 0;
  FakeImage.maxActiveDecodes = 0;

  return {
    dom,
    animationFrames,
    restore() {
      Object.assign(globalThis, {
        window: previous.window,
        document: previous.document,
        Image: previous.Image,
        IS_REACT_ACT_ENVIRONMENT: previous.reactAct,
      });
      dom.window.close();
    },
  };
}

async function settlePreload(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 0));
}

function flushFrame(animationFrames: Map<number, FrameRequestCallback>, timestamp: number): void {
  const [id, callback] = [...animationFrames.entries()][0] ?? [];
  assert.ok(callback);
  animationFrames.delete(id);
  callback(timestamp);
}

function frameImage(source: string): FakeImage {
  const image = FakeImage.instances.find(candidate => candidate.src === source);
  assert.ok(image, `expected a preload request for ${source}`);
  return image;
}

test('preloads progressively with a bounded window, plays frames, and releases references', async () => {
  const browser = createBrowser();
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let completionCount = 0;
  try {
    await act(async () => {
      root.render(<HomeHeroSequence finalImageUrl="" onComplete={() => { completionCount += 1; }} />);
      await settlePreload();
    });

    assert.equal(FakeImage.instances.length, HOME_HERO_PRELOAD_WINDOW);
    assert.equal(FakeImage.maxActiveDecodes, HOME_HERO_PRELOAD_WINDOW);
    assert.equal(container.querySelector('img')?.getAttribute('src'), HOME_HERO_FRAME_SOURCES[0]);
    assert.equal(browser.animationFrames.size, 1, 'playback is scheduled without waiting for all frames');
    assert.equal(completionCount, 0);

    for (let index = 0; index < HOME_HERO_FRAME_SOURCES.length; index += 1) {
      const image = frameImage(HOME_HERO_FRAME_SOURCES[index]);
      await act(async () => {
        image.finishDecode();
        await settlePreload();
      });
      act(() => flushFrame(browser.animationFrames, (index + 1) * (HOME_HERO_FRAME_DURATION_MS + 10)));
      assert.equal(FakeImage.maxActiveDecodes <= HOME_HERO_PRELOAD_WINDOW, true);
      assert.equal(
        container.querySelector('img')?.getAttribute('src'),
        HOME_HERO_FRAME_SOURCES[index],
        `frame ${index} should be displayed after it decodes`,
      );
    }

    assert.equal(completionCount, 1);
    assert.equal(browser.animationFrames.size, 0);
    assert.equal(FakeImage.instances.length, HOME_HERO_FRAME_SOURCES.length);
    assert.ok(FakeImage.instances.every(image => image.src === ''), 'completed playback releases preloaded image sources');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.restore();
  }
});

test('a failed frame is skipped without stopping playback or Home completion', async () => {
  const browser = createBrowser();
  const failedIndex = 9;
  const failedSource = HOME_HERO_FRAME_SOURCES[failedIndex];
  FakeImage.failingSources.add(failedSource);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let completionCount = 0;
  try {
    await act(async () => {
      root.render(<HomeHeroSequence finalImageUrl="" onComplete={() => { completionCount += 1; }} />);
      await settlePreload();
    });

    for (let index = 0; index < HOME_HERO_FRAME_SOURCES.length; index += 1) {
      if (index === failedIndex) {
        await act(async () => { await settlePreload(); });
        act(() => flushFrame(browser.animationFrames, (index + 1) * (HOME_HERO_FRAME_DURATION_MS + 10)));
        assert.notEqual(container.querySelector('img')?.getAttribute('src'), failedSource);
        continue;
      }

      const image = frameImage(HOME_HERO_FRAME_SOURCES[index]);
      await act(async () => {
        image.finishDecode();
        await settlePreload();
      });
      act(() => flushFrame(browser.animationFrames, (index + 1) * (HOME_HERO_FRAME_DURATION_MS + 10)));
      assert.equal(container.querySelector('img')?.getAttribute('src'), HOME_HERO_FRAME_SOURCES[index]);
    }

    assert.equal(completionCount, 1);
    assert.equal(browser.animationFrames.size, 0);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.restore();
  }
});

test('reduced motion loads only the final frame and does not animate', async () => {
  const browser = createBrowser(true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let completionCount = 0;
  try {
    await act(async () => {
      root.render(<HomeHeroSequence finalImageUrl="" onComplete={() => { completionCount += 1; }} />);
      await settlePreload();
    });
    assert.equal(FakeImage.instances.length, 1);
    assert.equal(FakeImage.instances[0].src, HOME_HERO_FRAME_SOURCES.at(-1));
    assert.equal(container.querySelector('img')?.getAttribute('src'), HOME_HERO_FRAME_SOURCES[0]);

    await act(async () => {
      FakeImage.instances[0].finishDecode();
      await settlePreload();
    });
    act(() => flushFrame(browser.animationFrames, 0));
    assert.equal(container.querySelector('img')?.getAttribute('src'), HOME_HERO_FRAME_SOURCES.at(-1));
    assert.equal(browser.animationFrames.size, 0);
    assert.equal(completionCount, 1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.restore();
  }
});

test('unmounting cancels outstanding frame requests and releases image references', async () => {
  const browser = createBrowser();
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<HomeHeroSequence finalImageUrl="" />);
    await settlePreload();
  });
  assert.equal(FakeImage.instances.length, HOME_HERO_PRELOAD_WINDOW);

  await act(async () => root.unmount());
  assert.ok(FakeImage.instances.every(image => image.src === ''));
  assert.equal(browser.animationFrames.size, 0);
  container.remove();
  browser.restore();
});

test('does not load or replay frames when the authenticated session completed playback', async () => {
  const browser = createBrowser();
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<HomeHeroSequence finalImageUrl="" playAnimation={false} />);
      await settlePreload();
    });
    assert.equal(FakeImage.instances.length, 0);
    assert.equal(container.querySelector('img')?.getAttribute('src'), HOME_HERO_FRAME_SOURCES.at(-1));
    assert.equal(browser.animationFrames.size, 0);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.restore();
  }
});

test('the frame loader never exceeds its window and releases images outside it', async () => {
  const browser = createBrowser();
  const loader = new HomeHeroFrameLoader(HOME_HERO_FRAME_SOURCES);
  try {
    loader.preloadWindow(0);
    assert.equal(FakeImage.instances.length, HOME_HERO_PRELOAD_WINDOW);

    FakeImage.instances[0].finishDecode();
    await settlePreload();
    loader.preloadWindow(1);

    assert.equal(FakeImage.instances.length, HOME_HERO_PRELOAD_WINDOW + 1);
    assert.equal(FakeImage.instances[0].src, '');
    assert.equal(FakeImage.maxActiveDecodes <= HOME_HERO_PRELOAD_WINDOW, true);
    assert.equal(loader.getStatus(1), 'loading');

    loader.releaseAll();
    assert.ok(FakeImage.instances.every(image => image.src === ''));
    assert.equal(loader.getStatus(1), 'missing');
  } finally {
    loader.releaseAll();
    browser.restore();
  }
});
