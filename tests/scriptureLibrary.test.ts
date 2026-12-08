import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { build } from 'esbuild';

type ScriptureLibrary = typeof import('../src/lib/scriptureLibrary');
type SlokaRow = {
  id: string;
  chapter_id: string;
  verse_number: number;
  verse_id: string;
  json_url: string;
  status: string;
};

const fixture: { rows: SlokaRow[]; error: { message: string } | null; queryCount: number } = {
  rows: [],
  error: null,
  queryCount: 0,
};

let libraryPromise: Promise<ScriptureLibrary> | undefined;

async function getLibrary(): Promise<ScriptureLibrary> {
  if (libraryPromise) return libraryPromise;
  libraryPromise = (async () => {
    (globalThis as typeof globalThis & { __scriptureSupabaseFixture?: unknown }).__scriptureSupabaseFixture = {
      from(table: string) {
        assert.equal(table, 'slokas');
        fixture.queryCount += 1;
        const query = {
          select() { return query; },
          eq() { return query; },
          order() { return query; },
          then(resolve: (value: unknown) => unknown, reject?: (error: unknown) => unknown) {
            return Promise.resolve({ data: fixture.rows, error: fixture.error }).then(resolve, reject);
          },
        };
        return query;
      },
    };

    const compiled = await build({
      entryPoints: ['src/lib/scriptureLibrary.ts'],
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      packages: 'external',
      plugins: [{
        name: 'scripture-supabase-fixture',
        setup(builder) {
          builder.onResolve({ filter: /^\.\/supabase$/ }, args => ({
            path: args.path,
            namespace: 'scripture-supabase',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'scripture-supabase' }, () => ({
            contents: 'export const supabase = globalThis.__scriptureSupabaseFixture;',
            loader: 'js',
          }));
        },
      }],
    });
    const module = { exports: {} as Record<string, unknown> };
    new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(
      createRequire(import.meta.url),
      module,
      module.exports,
    );
    return module.exports as ScriptureLibrary;
  })();
  return libraryPromise;
}

function rowsFor(base: string, count: number): SlokaRow[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${base}-id-${index + 1}`,
    chapter_id: `${base}-chapter`,
    verse_number: index + 1,
    verse_id: `${base}-verse-${index + 1}`,
    json_url: `https://scripture-test.invalid/${base}/${index + 1}`,
    status: 'Published',
  }));
}

function responseFor(verseNumber: number): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      id: `json-${verseNumber}`,
      verse_number: verseNumber,
      sanskrit: { devanagari: `verse-${verseNumber}` },
      languages: {
        en: { translation: `English ${verseNumber}` },
        te: { translation: `Telugu ${verseNumber}` },
      },
    }),
  } as Response;
}

function installFetch(fetcher: typeof fetch): () => void {
  const previous = globalThis.fetch;
  globalThis.fetch = fetcher;
  return () => { globalThis.fetch = previous; };
}

function tick(): Promise<void> {
  return new Promise(resolve => setImmediate(resolve));
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) return;
    await tick();
  }
  assert.fail('Timed out waiting for the Scripture request state.');
}

test('chapter JSON fetches use bounded concurrency, deduplicate chapter loads, and preserve verse order', async () => {
  const library = await getLibrary();
  const rows = rowsFor('bounded', 12);
  fixture.rows = rows;
  fixture.error = null;
  fixture.queryCount = 0;

  const started: string[] = [];
  const pending = new Map<string, () => void>();
  let active = 0;
  let maxActive = 0;
  const restoreFetch = installFetch((async input => {
    const url = String(input);
    started.push(url);
    active += 1;
    maxActive = Math.max(maxActive, active);
    return new Promise<Response>(resolve => {
      pending.set(url, () => {
        pending.delete(url);
        active -= 1;
        const index = rows.findIndex(row => row.json_url === url);
        resolve(responseFor(index + 1));
      });
    });
  }) as typeof fetch);

  try {
    const firstCache = new Map<string, import('../src/lib/scriptureLibrary').DynamicVerse[]>();
    const secondCache = new Map<string, import('../src/lib/scriptureLibrary').DynamicVerse[]>();
    const first = library.loadChapterVersesForLanguage('bounded-scripture', 'bounded-chapter', 'en', firstCache);
    const second = library.loadChapterVersesForLanguage('bounded-scripture', 'bounded-chapter', 'en', secondCache);

    await waitFor(() => started.length === 6);
    assert.equal(maxActive, 6);
    assert.equal(fixture.queryCount, 1, 'simultaneous chapter loads share the metadata request');
    for (const url of [...pending.keys()].reverse()) pending.get(url)?.();
    await waitFor(() => started.length === rows.length);
    for (const url of [...pending.keys()].reverse()) pending.get(url)?.();

    const [verses, sharedVerses] = await Promise.all([first, second]);
    assert.deepEqual(verses.map(verse => verse.verseNumber), rows.map(row => row.verse_number));
    assert.deepEqual(verses, sharedVerses);
    assert.equal(maxActive, 6, 'the worker pool never exceeds the concurrency limit');
    assert.equal(firstCache.has('bounded-scripture:bounded-chapter:en'), true);
    assert.equal(secondCache.has('bounded-scripture:bounded-chapter:en'), true);

    const englishQueries = fixture.queryCount;
    const telugu = await library.loadChapterVersesForLanguage(
      'bounded-scripture',
      'bounded-chapter',
      'te',
      new Map(),
    );
    assert.equal(fixture.queryCount, englishQueries + 1, 'language variants share the fetched JSON');
    assert.equal(started.length, rows.length);
    assert.deepEqual(telugu.map(verse => verse.translation), rows.map((_, index) => `Telugu ${index + 1}`));
  } finally {
    restoreFetch();
  }
});

test('successful verse JSON is cached and concurrent requests for its URL share one fetch', async () => {
  const library = await getLibrary();
  let fetchCount = 0;
  let resolveFetch!: (response: Response) => void;
  const restoreFetch = installFetch((async () => {
    fetchCount += 1;
    return new Promise<Response>(resolve => { resolveFetch = resolve; });
  }) as typeof fetch);

  try {
    const first = library.fetchSlokaJson('https://scripture-test.invalid/shared');
    const second = library.fetchSlokaJson('https://scripture-test.invalid/shared');
    await tick();
    assert.equal(fetchCount, 1);
    resolveFetch(responseFor(1));
    assert.deepEqual(await first, await second);
    await library.fetchSlokaJson('https://scripture-test.invalid/shared');
    assert.equal(fetchCount, 1, 'a successful payload is reused after its request completes');
  } finally {
    restoreFetch();
  }
});

test('partial chapter failures retry only failed verse JSON and preserve language and order', async () => {
  const library = await getLibrary();
  const rows = rowsFor('retry', 3);
  fixture.rows = rows;
  fixture.error = null;
  fixture.queryCount = 0;
  const requestCounts = new Map<string, number>();
  const restoreFetch = installFetch((async input => {
    const url = String(input);
    const requestCount = (requestCounts.get(url) ?? 0) + 1;
    requestCounts.set(url, requestCount);
    if (url === rows[1].json_url && requestCount === 1) {
      throw new Error('temporary network failure');
    }
    return responseFor(rows.findIndex(row => row.json_url === url) + 1);
  }) as typeof fetch);
  const cache = new Map<string, import('../src/lib/scriptureLibrary').DynamicVerse[]>();
  const originalError = console.error;
  console.error = () => undefined;

  try {
    const partial = await library.loadChapterVersesForLanguage('retry-scripture', 'retry-chapter', 'te', cache);
    assert.deepEqual(partial.map(verse => verse.verseNumber), [1, 3]);
    assert.equal(cache.has('retry-scripture:retry-chapter:te'), false);

    const recovered = await library.loadChapterVersesForLanguage('retry-scripture', 'retry-chapter', 'te', cache);
    assert.deepEqual(recovered.map(verse => verse.verseNumber), [1, 2, 3]);
    assert.deepEqual(recovered.map(verse => verse.translation), ['Telugu 1', 'Telugu 2', 'Telugu 3']);
    assert.deepEqual(rows.map(row => requestCounts.get(row.json_url)), [1, 2, 1]);
    assert.equal(cache.has('retry-scripture:retry-chapter:te'), true);
    assert.equal(fixture.queryCount, 2);
  } finally {
    console.error = originalError;
    restoreFetch();
  }
});

test('reader preserves published examples by language without inventing missing content', async () => {
  const { parseVersePayload } = await getLibrary();
  const payload = { id: '2.3', verse_number: 3, sanskrit: { devanagari: 'कर्म', transliteration: 'karma' },
    languages: { en: { translation: 'Published translation', example: 'Published example' }, te: { example: 'ప్రచురించిన ఉదాహరణ' } } };
  assert.equal(parseVersePayload(payload, 'en', '').example, 'Published example');
  assert.equal(parseVersePayload(payload, 'te', '').example, 'ప్రచురించిన ఉదాహరణ');
  for (const language of ['hi', 'kn', 'ml', 'ta', 'sa']) {
    const verse = parseVersePayload(payload, language, '');
    assert.equal(verse.example, '');
    assert.equal(verse.sanskrit, 'कर्म');
    assert.equal(verse.transliteration, 'karma');
    assert.equal(verse.id, '2.3');
  }
});
