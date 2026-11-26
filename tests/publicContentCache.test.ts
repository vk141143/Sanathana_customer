import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { publicContent } from '../src/lib/publicContentCache';
import { cache } from '../src/lib/cache';

test('public requests deduplicate, reuse cached results, expire and retry failures', async () => {
  const dom = new JSDOM('', { url: 'http://localhost' });
  const previous = globalThis.localStorage;
  Object.assign(globalThis, { localStorage: dom.window.localStorage });
  try {
    let calls = 0;
    let resolve!: (value: string[]) => void;
    const fetcher = () => { calls++; return new Promise<string[]>(done => { resolve = done; }); };
    const first = publicContent('catalogue-test', fetcher);
    const second = publicContent('catalogue-test', fetcher);
    await Promise.resolve();
    assert.equal(calls, 1);
    resolve(['published']);
    assert.deepEqual(await first, await second);
    assert.deepEqual(await publicContent('catalogue-test', fetcher), ['published']);
    assert.equal(calls, 1);
    cache.set('catalogue-test', ['expired'], -1);
    assert.deepEqual(await publicContent('catalogue-test', async () => ['fresh']), ['fresh']);
    await assert.rejects(publicContent('failure-test', async () => { throw Error('offline'); }), /offline/);
    assert.equal(cache.get('failure-test'), null);
    assert.deepEqual(await publicContent('failure-test', async () => ['retry']), ['retry']);
  } finally { Object.assign(globalThis, { localStorage: previous }); dom.window.close(); }
});
