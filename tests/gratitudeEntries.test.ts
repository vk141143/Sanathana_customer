// tests/gratitudeEntries.test.ts
//
// Unit tests for src/services/sadhana/gratitudeEntries.ts
//
// Uses the same esbuild + new Function pattern as practiceSessions.test.ts.
// No live database connection required.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { build } from 'esbuild';
import type {
  getTodayGratitudeEntry as GetToday,
  getGratitudeHistory as GetHistory,
  saveGratitudeEntry as SaveEntry,
  updateGratitudeEntry as UpdateEntry,
  deleteGratitudeEntry as DeleteEntry,
  GratitudeEntry,
  GratitudeEntryInput,
} from '../src/services/sadhana/gratitudeEntries';

type GratitudeEntriesModule = {
  getTodayGratitudeEntry: typeof GetToday;
  getGratitudeHistory: typeof GetHistory;
  saveGratitudeEntry: typeof SaveEntry;
  updateGratitudeEntry: typeof UpdateEntry;
  deleteGratitudeEntry: typeof DeleteEntry;
};

// ── Constants ────────────────────────────────────────────────────────────────

const CUSTOMER_A = '11111111-1111-4111-8111-111111111111';
const CUSTOMER_B = '22222222-2222-4222-8222-222222222222';
const TODAY = '2025-01-15';
const ENTRY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const VALID_INPUT: GratitudeEntryInput = {
  entry_one: 'A peaceful morning and a warm meal.',
  entry_two: 'My sister, who always listens.',
  entry_three: 'I appreciate that I keep trying.',
};

function makeEntry(overrides: Partial<GratitudeEntry> = {}): GratitudeEntry {
  return {
    id: ENTRY_ID,
    customer_id: CUSTOMER_A,
    gratitude_date: TODAY,
    entry_one: VALID_INPUT.entry_one,
    entry_two: VALID_INPUT.entry_two,
    entry_three: VALID_INPUT.entry_three,
    created_at: '2025-01-15T06:00:00Z',
    updated_at: '2025-01-15T06:00:00Z',
    ...overrides,
  };
}

// ── Module loader ─────────────────────────────────────────────────────────────

type StubConfig = {
  customerId: string | null;
  dbResult: { data: unknown; error: unknown };
};

// The stub is written as a plain string so template literal interpolation
// in the outer TypeScript source does not interfere with the inner JS code.
// We pass the result JSON via a separate __RESULT__ global injected by esbuild
// define, but the simplest approach is to serialise it into the stub text
// at build time — which is what we do here by constructing the string in JS
// before passing it to esbuild as virtual module contents.

function buildDbStub(result: { data: unknown; error: unknown }): string {
  const serialised = JSON.stringify(result);
  // The Supabase JS client is used as a thenable chain. Different query
  // patterns terminate differently:
  //   - getGratitudeHistory: .select().eq().order().limit() → awaited directly (thenable)
  //   - getTodayGratitudeEntry: .select().eq().eq().maybeSingle()
  //   - saveGratitudeEntry: .upsert().select().single()
  //   - updateGratitudeEntry: .update().eq().eq().select().maybeSingle()
  //   - deleteGratitudeEntry: .delete().eq().eq() → awaited directly (thenable)
  //
  // We make every chain node both thenable (resolves with the result) and
  // expose .single() / .maybeSingle() so all patterns are covered.
  return `
    var RESULT = ${serialised};
    var ARRAY_RESULT = { data: Array.isArray(RESULT.data) ? RESULT.data : [], error: RESULT.error };
    function chain() {
      var q = {};
      q.select = function() { return chain(); };
      q.eq    = function() { return chain(); };
      q.order = function() { return chain(); };
      q.limit = function() { return chain(); };
      q.upsert  = function() { return chain(); };
      q.update  = function() { return chain(); };
      q.delete  = function() { return chain(); };
      q.single      = function() { return Promise.resolve(RESULT); };
      q.maybeSingle = function() { return Promise.resolve(RESULT); };
      // Thenable: used by getGratitudeHistory (array) and deleteGratitudeEntry (no data).
      // We detect array queries by whether RESULT.data is an array.
      q.then = function(resolve, reject) {
        return Promise.resolve(Array.isArray(RESULT.data) ? ARRAY_RESULT : RESULT).then(resolve, reject);
      };
      return q;
    }
    exports.getCustomerSupabase = function() {
      return { from: function() { return chain(); } };
    };
  `;
}

function buildAuthStub(customerId: string | null): string {
  if (customerId === null) {
    return 'exports.resolveCanonicalCustomer = async function() { return null; };';
  }
  return (
    'exports.resolveCanonicalCustomer = async function() {' +
    ' return { customerId: ' + JSON.stringify(customerId) + ', legacyFirebaseUid: null };' +
    ' };'
  );
}

async function loadModule(config: StubConfig): Promise<GratitudeEntriesModule> {
  const authStub = buildAuthStub(config.customerId);
  const dbStub = buildDbStub(config.dbResult);

  const built = await build({
    entryPoints: ['src/services/sadhana/gratitudeEntries.ts'],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    packages: 'external',
    plugins: [{
      name: 'gratitude-entries-test-stubs',
      setup(builder) {
        builder.onResolve({ filter: /\/lib\/(auth|customerSupabase)$/ }, args => ({
          path: args.path,
          namespace: 'gratitude-entries-test',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'gratitude-entries-test' }, args => ({
          contents: args.path.endsWith('customerSupabase') ? dbStub : authStub,
          loader: 'js',
        }));
      },
    }],
  });

  const mod = { exports: {} as Record<string, unknown> };
  new Function('require', 'module', 'exports', built.outputFiles[0].text)(
    createRequire(import.meta.url),
    mod,
    mod.exports,
  );
  return mod.exports as unknown as GratitudeEntriesModule;
}

// ── getTodayGratitudeEntry ────────────────────────────────────────────────────

test('getTodayGratitudeEntry — returns null when no entry exists', async () => {
  const { getTodayGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: null, error: null },
  });
  assert.equal(await getTodayGratitudeEntry(TODAY), null);
});

test('getTodayGratitudeEntry — returns parsed entry when one exists', async () => {
  const { getTodayGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: makeEntry(), error: null },
  });
  const result = await getTodayGratitudeEntry(TODAY);
  assert.ok(result);
  assert.equal(result.customer_id, CUSTOMER_A);
  assert.equal(result.gratitude_date, TODAY);
  assert.equal(result.entry_one, VALID_INPUT.entry_one);
});

test('getTodayGratitudeEntry — throws when not signed in', async () => {
  const { getTodayGratitudeEntry } = await loadModule({
    customerId: null,
    dbResult: { data: null, error: null },
  });
  await assert.rejects(() => getTodayGratitudeEntry(TODAY), /sign in/i);
});

test('getTodayGratitudeEntry — throws on database error', async () => {
  const { getTodayGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: null, error: { code: '42501', message: 'permission denied' } },
  });
  await assert.rejects(() => getTodayGratitudeEntry(TODAY), /could not be loaded/i);
});

test('getTodayGratitudeEntry — throws when row belongs to different customer', async () => {
  const { getTodayGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: makeEntry({ customer_id: CUSTOMER_B }), error: null },
  });
  await assert.rejects(() => getTodayGratitudeEntry(TODAY), /did not match the signed-in account/i);
});

test('getTodayGratitudeEntry — throws on malformed row shape', async () => {
  const { getTodayGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: { id: 123, customer_id: CUSTOMER_A }, error: null },
  });
  await assert.rejects(() => getTodayGratitudeEntry(TODAY), /unexpected row shape/i);
});

// ── getGratitudeHistory ───────────────────────────────────────────────────────

test('getGratitudeHistory — returns empty array when no history', async () => {
  const { getGratitudeHistory } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: [], error: null },
  });
  assert.deepEqual(await getGratitudeHistory(), []);
});

test('getGratitudeHistory — returns parsed entries', async () => {
  const entries = [
    makeEntry({ gratitude_date: '2025-01-15' }),
    makeEntry({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', gratitude_date: '2025-01-14' }),
  ];
  const { getGratitudeHistory } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: entries, error: null },
  });
  const result = await getGratitudeHistory();
  assert.equal(result.length, 2);
  assert.equal(result[0].gratitude_date, '2025-01-15');
});

test('getGratitudeHistory — throws when not signed in', async () => {
  const { getGratitudeHistory } = await loadModule({
    customerId: null,
    dbResult: { data: [], error: null },
  });
  await assert.rejects(() => getGratitudeHistory(), /sign in/i);
});

test('getGratitudeHistory — throws when any row belongs to different customer', async () => {
  const { getGratitudeHistory } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: {
      data: [makeEntry(), makeEntry({ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', customer_id: CUSTOMER_B })],
      error: null,
    },
  });
  await assert.rejects(() => getGratitudeHistory(), /did not match the signed-in account/i);
});

test('getGratitudeHistory — throws on database error', async () => {
  const { getGratitudeHistory } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: null, error: { code: '42501', message: 'permission denied' } },
  });
  await assert.rejects(() => getGratitudeHistory(), /could not be loaded/i);
});

// ── saveGratitudeEntry ────────────────────────────────────────────────────────

test('saveGratitudeEntry — saves and returns entry', async () => {
  const { saveGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: makeEntry(), error: null },
  });
  const result = await saveGratitudeEntry(TODAY, VALID_INPUT);
  assert.ok(result);
  assert.equal(result.customer_id, CUSTOMER_A);
  assert.equal(result.entry_one, VALID_INPUT.entry_one);
});

test('saveGratitudeEntry — throws when not signed in', async () => {
  const { saveGratitudeEntry } = await loadModule({
    customerId: null,
    dbResult: { data: null, error: null },
  });
  await assert.rejects(() => saveGratitudeEntry(TODAY, VALID_INPUT), /sign in/i);
});

test('saveGratitudeEntry — throws when any entry is empty after trim', async () => {
  const { saveGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: null, error: null },
  });
  await assert.rejects(
    () => saveGratitudeEntry(TODAY, { ...VALID_INPUT, entry_two: '   ' }),
    /answer all three questions/i,
  );
});

test('saveGratitudeEntry — throws when any entry exceeds 500 characters', async () => {
  const { saveGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: null, error: null },
  });
  await assert.rejects(
    () => saveGratitudeEntry(TODAY, { ...VALID_INPUT, entry_one: 'x'.repeat(501) }),
    /500 characters/i,
  );
});

test('saveGratitudeEntry — throws on database error', async () => {
  const { saveGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: null, error: { code: '23505', message: 'unique violation' } },
  });
  await assert.rejects(() => saveGratitudeEntry(TODAY, VALID_INPUT), /could not be saved/i);
});

test('saveGratitudeEntry — throws when saved row belongs to different customer', async () => {
  const { saveGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: makeEntry({ customer_id: CUSTOMER_B }), error: null },
  });
  await assert.rejects(() => saveGratitudeEntry(TODAY, VALID_INPUT), /did not match the signed-in account/i);
});

// ── updateGratitudeEntry ──────────────────────────────────────────────────────

test('updateGratitudeEntry — updates and returns entry', async () => {
  const updated = makeEntry({ entry_one: 'Updated answer.' });
  const { updateGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: updated, error: null },
  });
  const result = await updateGratitudeEntry(ENTRY_ID, { ...VALID_INPUT, entry_one: 'Updated answer.' });
  assert.equal(result.entry_one, 'Updated answer.');
});

test('updateGratitudeEntry — throws when entry not found (null data)', async () => {
  const { updateGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: null, error: null },
  });
  await assert.rejects(() => updateGratitudeEntry(ENTRY_ID, VALID_INPUT), /not found or does not belong/i);
});

test('updateGratitudeEntry — throws when not signed in', async () => {
  const { updateGratitudeEntry } = await loadModule({
    customerId: null,
    dbResult: { data: null, error: null },
  });
  await assert.rejects(() => updateGratitudeEntry(ENTRY_ID, VALID_INPUT), /sign in/i);
});

test('updateGratitudeEntry — throws when any entry is empty', async () => {
  const { updateGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: null, error: null },
  });
  await assert.rejects(
    () => updateGratitudeEntry(ENTRY_ID, { ...VALID_INPUT, entry_three: '' }),
    /answer all three questions/i,
  );
});

// ── deleteGratitudeEntry ──────────────────────────────────────────────────────

test('deleteGratitudeEntry — resolves without error on success', async () => {
  const { deleteGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: null, error: null },
  });
  await assert.doesNotReject(() => deleteGratitudeEntry(ENTRY_ID));
});

test('deleteGratitudeEntry — throws on database error', async () => {
  const { deleteGratitudeEntry } = await loadModule({
    customerId: CUSTOMER_A,
    dbResult: { data: null, error: { code: '42501', message: 'permission denied' } },
  });
  await assert.rejects(() => deleteGratitudeEntry(ENTRY_ID), /could not be deleted/i);
});

test('deleteGratitudeEntry — throws when not signed in', async () => {
  const { deleteGratitudeEntry } = await loadModule({
    customerId: null,
    dbResult: { data: null, error: null },
  });
  await assert.rejects(() => deleteGratitudeEntry(ENTRY_ID), /sign in/i);
});
