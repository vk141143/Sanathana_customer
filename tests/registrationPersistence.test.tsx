import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { readRegistrationDraft, saveRegistrationDraft, clearRegistrationDraft } from '../src/lib/registrationDraft';

test('registration survives remount and foreground, retries errors, resends, and restores completion without secrets', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true });
  let sends = 0;
  let verificationError = 'Token has expired';
  let session: any = null;
  (globalThis as any).__authFixture = {
    requestRegisterOtp: async () => { sends++; },
    verifyRegisterOtp: async () => { if (verificationError) throw new Error(verificationError); session = { user: { email: 'seeker@example.com' } }; return 'secret-token'; },
    completeRegistration: async () => ({ id: 'customer', email: 'seeker@example.com', fullName: 'Seeker' }),
    login: async () => {}, requestForgotOtp: async () => {}, verifyForgotOtp: async () => {}, resetPassword: async () => {},
    supabase: { auth: { getSession: async () => ({ data: { session }, error: null }) } },
  };
  const compiled = await build({ entryPoints: ['src/components/AuthView.tsx'], bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external', plugins: [{ name: 'auth-fixture', setup(b) {
    b.onResolve({ filter: /lib\/(auth|supabase)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const { requestRegisterOtp, verifyRegisterOtp, completeRegistration, login, requestForgotOtp, verifyForgotOtp, resetPassword, supabase } = globalThis.__authFixture;', loader: 'js' }));
  } }] });
  const mod = { exports: {} as any };
  new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
  const View = mod.exports.AuthView;
  const container = document.getElementById('root')!;
  let root = createRoot(container);
  const mount = async () => { await act(async () => root.render(<View onSignInSuccess={() => {}} onTabChange={() => {}} />)); };
  const remount = async () => { await act(async () => root.unmount()); root = createRoot(container); await mount(); };
  const submit = async () => { await act(async () => { container.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); }); };
  try {
    saveRegistrationDraft({ stage: 'register-email', email: 'seeker@example.com', fullName: 'Seeker', requestedAt: 0 });
    await mount(); await submit();
    assert.equal(sends, 1);
    assert.match(container.textContent!, /Verify Your Email/);
    await remount();
    for (let i = 0; i < 3; i++) await act(async () => { document.dispatchEvent(new dom.window.Event('visibilitychange')); });
    assert.match(container.textContent!, /seeker@example.com/);
    assert.equal(sends, 1, 'foregrounding must never send an OTP');
    assert.match(container.textContent!, /Resend in/);
    await submit();
    assert.match(container.textContent!, /Token has expired/);
    assert.equal(readRegistrationDraft()?.stage, 'register-otp');
    verificationError = 'Invalid code'; await submit();
    assert.match(container.textContent!, /Invalid code/);
    saveRegistrationDraft({ ...readRegistrationDraft()!, requestedAt: Date.now() - 61000 });
    await remount();
    const resend = Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'Resend code')!;
    await act(async () => { resend.click(); resend.click(); });
    assert.equal(sends, 2, 'parallel resends are prevented');
    assert.equal(readRegistrationDraft()?.fullName, 'Seeker');
    verificationError = ''; await submit(); await remount();
    assert.match(container.textContent!, /Complete Your Profile/);
    assert.equal(container.querySelector<HTMLInputElement>('input[placeholder="Full Name"]')!.value, 'Seeker');
    assert.equal(container.querySelector<HTMLInputElement>('input[type="password"]')!.value, '');
    assert.doesNotMatch(localStorage.getItem('sanatana_registration_draft_v1')!, /secret-token|password|otp"/);
    session = null; await remount();
    assert.match(container.textContent!, /Please verify your email again/);
    assert.equal(readRegistrationDraft()?.stage, 'register-otp');
    clearRegistrationDraft();
    localStorage.setItem('sanatana_registration_draft_v1', '{bad');
    assert.equal(readRegistrationDraft(), null);
  } finally { await act(async () => root.unmount()); dom.window.close(); delete (globalThis as any).__authFixture; }
});
