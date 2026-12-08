import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  hasRecentAuthentication,
  authTimeFromTokenClaims,
  resolveCustomerIdentity,
  type CustomerProfile,
  type VerifiedCustomerToken,
} from '../supabase/functions/_shared/identity.ts';
import {
  corsHeaders,
  isAllowedOrigin,
  readJsonObject,
  validUuid,
} from '../supabase/functions/_shared/http.ts';

test('account deletion CORS allows local and production origins only', () => {
  assert.equal(isAllowedOrigin('http://localhost:3000'), true);
  assert.equal(isAllowedOrigin('https://harved.netlify.app'), true);
  assert.equal(isAllowedOrigin('https://untrusted.example'), false);

  const allowed = corsHeaders('http://localhost:3000');
  assert.equal(allowed.get('access-control-allow-origin'), 'http://localhost:3000');
  assert.match(allowed.get('access-control-allow-methods') ?? '', /POST/);
  assert.match(allowed.get('access-control-allow-methods') ?? '', /OPTIONS/);
  assert.match(allowed.get('access-control-allow-headers') ?? '', /authorization/i);
  assert.match(allowed.get('access-control-allow-headers') ?? '', /apikey/i);
  assert.match(allowed.get('access-control-allow-headers') ?? '', /content-type/i);
  assert.match(allowed.get('access-control-allow-headers') ?? '', /x-client-info/i);
  assert.equal(allowed.get('vary'), 'Origin');

  const rejected = corsHeaders('https://untrusted.example');
  assert.equal(rejected.get('access-control-allow-origin'), null);
});

test('delete-account gateway setting preserves function-level JWT verification', () => {
  const config = readFileSync(
    new URL('../supabase/config.toml', import.meta.url),
    'utf8',
  );
  const deleteAccountSection = config.match(
    /\[functions\.delete-account\][\s\S]*?(?=\n\[|$)/,
  )?.[0];
  assert.ok(deleteAccountSection);
  assert.match(deleteAccountSection, /verify_jwt\s*=\s*false/);
  assert.doesNotMatch(deleteAccountSection, /verify_jwt\s*=\s*true/);
});

const profile: CustomerProfile = {
  id: 'fa70b7bb-593a-4a2d-b1ef-c1c84cb6434c',
  email: 'devotee@example.test',
  legacyFirebaseUid: 'historical-firebase-uid',
  fullName: 'Devotee',
};

test('customer identity resolution uses a verified Supabase subject and treats legacy UID as metadata', async () => {
  const verified: VerifiedCustomerToken = {
    subject: profile.id,
    email: profile.email,
    authTime: 1_700_000_000,
  };
  let profileLookups = 0;
  const result = await resolveCustomerIdentity(
    'verified-bearer',
    async token => token === 'verified-bearer' ? verified : null,
    async identity => {
      profileLookups += 1;
      assert.equal(identity.subject, profile.id);
      return profile;
    },
  );

  assert.equal(result?.profile?.id, profile.id);
  assert.equal(result?.profile?.legacyFirebaseUid, 'historical-firebase-uid');
  assert.equal(profileLookups, 1);
});

test('verified Supabase identity remains usable when its customer profile is absent', async () => {
  const verified: VerifiedCustomerToken = {
    subject: profile.id,
    email: profile.email,
    authTime: 1_700_000_000,
  };
  const result = await resolveCustomerIdentity(
    'verified-bearer',
    async () => verified,
    async () => null,
  );

  assert.equal(result?.token.subject, profile.id);
  assert.equal(result?.profile, null);
});

test('an unverified or Firebase bearer cannot trigger customer profile lookup', async () => {
  let profileLookups = 0;
  const result = await resolveCustomerIdentity(
    'firebase-shaped-token',
    async () => null,
    async () => {
      profileLookups += 1;
      return profile;
    },
  );

  assert.equal(result, null);
  assert.equal(profileLookups, 0);
});

test('account deletion requires a recent, non-future authentication time', () => {
  assert.equal(hasRecentAuthentication(9_500, 10_000, 600), true);
  assert.equal(hasRecentAuthentication(9_399, 10_000, 600), false);
  assert.equal(hasRecentAuthentication(10_061, 10_000, 600), false);
  assert.equal(hasRecentAuthentication(null, 10_000, 600), false);
  assert.equal(hasRecentAuthentication(9_700, 10_000, 300), true);
  assert.equal(hasRecentAuthentication(9_699, 10_000, 300), false);
});

test('recent authentication time uses verified auth_time or Supabase AMR timestamps', () => {
  assert.equal(authTimeFromTokenClaims({ auth_time: 9_700, amr: [{ timestamp: 9_900 }] }), 9_700);
  assert.equal(authTimeFromTokenClaims({ amr: [{ timestamp: 9_500 }, { timestamp: 9_900 }] }), 9_900);
  assert.equal(authTimeFromTokenClaims({ amr: [{ timestamp: 'invalid' }] }), null);
});

test('request validation rejects oversized JSON and malformed identifiers', async () => {
  const tooLarge = new Request('https://example.test', {
    method: 'POST',
    headers: { 'Content-Length': '16385' },
    body: '{}',
  });
  assert.equal(await readJsonObject(tooLarge), null);

  let chunkedBodyCancelled = false;
  const chunkedBody = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(16_385));
    },
    cancel() {
      chunkedBodyCancelled = true;
    },
  });
  const chunkedTooLarge = new Request('https://example.test', {
    method: 'POST',
    body: chunkedBody,
    duplex: 'half',
  } as RequestInit & { duplex: 'half' });
  assert.equal(await readJsonObject(chunkedTooLarge), null);
  assert.equal(chunkedBodyCancelled, true);

  const valid = new Request('https://example.test', {
    method: 'POST',
    body: JSON.stringify({ action: 'list' }),
  });
  assert.deepEqual(await readJsonObject(valid), { action: 'list' });
  assert.equal(validUuid(profile.id), true);
  assert.equal(validUuid('not-a-uuid'), false);
});
