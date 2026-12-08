import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { build } from 'esbuild';

type CustomerNotifications = typeof import('../src/services/customerNotifications');
type FeedCall = {
  name: string;
  options: { body: Record<string, unknown>; headers: Record<string, string> };
  resolve: (result: { data: unknown; error: Error | null }) => void;
};

const fixture: { token: string | null; calls: FeedCall[] } = { token: 'token-a', calls: [] };
let notificationsPromise: Promise<CustomerNotifications> | undefined;

async function getCustomerNotifications(): Promise<CustomerNotifications> {
  if (notificationsPromise) return notificationsPromise;
  notificationsPromise = (async () => {
    const globals = globalThis as typeof globalThis & {
      __customerNotificationFixture?: unknown;
      __customerNotificationToken?: () => Promise<string | null>;
    };
    globals.__customerNotificationFixture = {
      functions: {
        invoke(name: string, options: FeedCall['options']) {
          return new Promise<{ data: unknown; error: Error | null }>(resolve => {
            fixture.calls.push({ name, options, resolve });
          });
        },
      },
    };
    globals.__customerNotificationToken = async () => fixture.token;

    const compiled = await build({
      entryPoints: ['src/services/customerNotifications.ts'],
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      packages: 'external',
      plugins: [{
        name: 'customer-notification-fixtures',
        setup(builder) {
          builder.onResolve({ filter: /^\.\.\/lib\/(supabase|customerAccessToken)$/ }, args => ({
            path: args.path,
            namespace: 'customer-notification-fixture',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'customer-notification-fixture' }, args => ({
            contents: args.path.endsWith('customerAccessToken')
              ? 'export const getCustomerAccessToken = () => globalThis.__customerNotificationToken();'
              : 'export const supabase = globalThis.__customerNotificationFixture;',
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
    return module.exports as CustomerNotifications;
  })();
  return notificationsPromise;
}

function tick(): Promise<void> {
  return new Promise(resolve => setImmediate(resolve));
}

test('unread notification requests share only an in-flight request for the same identity and seen IDs', async () => {
  const service = await getCustomerNotifications();
  fixture.token = 'token-a';
  fixture.calls = [];

  const first = service.countUnreadCustomerNotifications(['seen-b', 'seen-a']);
  const second = service.countUnreadCustomerNotifications(['seen-a', 'seen-b']);
  await tick();
  assert.equal(fixture.calls.length, 1, 'equivalent simultaneous requests share one Edge Function call');
  assert.equal(fixture.calls[0].name, 'customer-notification-feed');
  assert.equal(fixture.calls[0].options.headers.Authorization, 'Bearer token-a');

  fixture.token = 'token-b';
  const otherIdentity = service.countUnreadCustomerNotifications(['seen-a', 'seen-b']);
  await tick();
  assert.equal(fixture.calls.length, 2, 'different customer tokens never share a response');
  assert.equal(fixture.calls[1].options.headers.Authorization, 'Bearer token-b');

  fixture.calls[0].resolve({ data: { unreadCount: 4 }, error: null });
  fixture.calls[1].resolve({ data: { unreadCount: 7 }, error: null });
  assert.deepEqual(await Promise.all([first, second, otherIdentity]), [4, 4, 7]);

  const nextRefresh = service.countUnreadCustomerNotifications(['seen-a', 'seen-b']);
  await tick();
  assert.equal(fixture.calls.length, 3, 'completed requests are not cached across polling intervals');
  fixture.calls[2].resolve({ data: { unreadCount: 2 }, error: null });
  assert.equal(await nextRefresh, 2);
});
