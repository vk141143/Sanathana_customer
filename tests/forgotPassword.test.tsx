import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { CHECKPOINTS } from '../src/lib/introSequence';
import { clearJourney, JOURNEY_KEY, newJourney, saveJourney } from '../src/lib/authJourneyState';

test('recovery and registration preserve their checkpoint flows and support a fresh login', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const originalNow = Date.now;
  let currentTime = 1_700_000_000_000;
  Date.now = () => currentTime;

  const calls = {
    requested: [] as string[],
    registerRequested: 0,
    registerVerified: 0,
    registrationCompleted: 0,
    verified: [] as Array<{ email: string; otp: string }>,
    resets: [] as Array<{ email: string; password: string }>,
    cancelled: 0,
    logins: [] as Array<{ email: string; password: string }>,
    entered: 0,
  };
  const backHandlers = new Map<object, () => boolean>();
  const authJourneyFixture = {
    backHandlers,
    dispatchBack: () => Array.from(backHandlers.values()).some(handler => handler()),
    requestRegisterOtp: async () => { calls.registerRequested++; },
    verifyRegisterOtp: async () => { calls.registerVerified++; return ''; },
    completeRegistration: async () => { calls.registrationCompleted++; return {}; },
    login: async (email: string, password: string) => {
      calls.logins.push({ email, password });
      return { id: 'customer', email, fullName: 'Seeker', avatarUrl: null, dayStreak: 0, booksRead: 0, eventsCount: 0, chantCount: 108 };
    },
    getSessionUser: async () => ({ id: 'customer', email: 'seeker@example.com', fullName: 'Seeker', avatarUrl: null, dayStreak: 0, booksRead: 0, eventsCount: 0, chantCount: 108 }),
    requestForgotOtp: async (email: string) => { calls.requested.push(email); },
    verifyForgotOtp: async (email: string, otp: string) => {
      calls.verified.push({ email, otp });
      if (otp === '11111111') throw new Error('That reset code is invalid or expired. Request a new code and try again.');
    },
    resetPassword: async (email: string, password: string) => {
      calls.resets.push({ email, password });
      return { sessionCleared: true };
    },
    cancelForgotPassword: async () => { calls.cancelled++; },
    supabase: { auth: { getUser: async () => ({ data: { user: null }, error: null }) } },
  };
  (globalThis as any).__authJourneyFixture = authJourneyFixture;
  (globalThis as any).__journeyControllerFixture = null;
  (globalThis as any).Audio = class {
    src = '';
    currentTime = 0;
    loop = false;
    volume = 1;
    preload = '';
    pause() {}
    addEventListener() {}
    removeEventListener() {}
  };

  const compiled = await build({
    entryPoints: ['src/components/journey/AuthenticationJourney.tsx'],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    packages: 'external',
    loader: { '.css': 'empty' },
    plugins: [{
      name: 'journey-test-fixtures',
      setup(builder) {
        builder.onResolve({ filter: /lib\/auth$/ }, args => ({ path: args.path, namespace: 'journey-auth' }));
        builder.onLoad({ filter: /.*/, namespace: 'journey-auth' }, () => ({
          contents: 'export const { cancelForgotPassword, completeRegistration, getSessionUser, login, requestForgotOtp, requestRegisterOtp, resetPassword, verifyForgotOtp, verifyRegisterOtp } = globalThis.__authJourneyFixture;',
          loader: 'js',
        }));
        builder.onResolve({ filter: /lib\/supabase$/ }, args => ({ path: args.path, namespace: 'journey-supabase' }));
        builder.onLoad({ filter: /.*/, namespace: 'journey-supabase' }, () => ({
          contents: 'export const { supabase } = globalThis.__authJourneyFixture;',
          loader: 'js',
        }));
        builder.onResolve({ filter: /lib\/IntroAnimationController$/ }, args => ({ path: args.path, namespace: 'journey-controller' }));
        builder.onLoad({ filter: /.*/, namespace: 'journey-controller' }, () => ({
          contents: `export class IntroAnimationController {
            constructor(_host, options) { this.options = options; this.playCount = 0; this.resumeCount = 0; globalThis.__journeyControllerFixture = this; }
            play() { this.playCount++; }
            pause() {}
            resume() { this.resumeCount++; }
            destroy() {}
            trigger(position) { this.options.onCheckpoint(position); }
          }`,
          loader: 'js',
        }));
        builder.onResolve({ filter: /lib\/audioFocus$/ }, args => ({ path: args.path, namespace: 'journey-audio-focus' }));
        builder.onLoad({ filter: /.*/, namespace: 'journey-audio-focus' }, () => ({
          contents: 'export const registerAudioFocus = audio => audio;',
          loader: 'js',
        }));
        builder.onResolve({ filter: /lib\/androidBack$/ }, args => ({ path: args.path, namespace: 'journey-back' }));
        builder.onLoad({ filter: /.*/, namespace: 'journey-back' }, () => ({
          contents: `import { useEffect, useRef } from 'react';
            export const useAndroidBackHandler = (handler, enabled = true) => {
              const latest = useRef(handler);
              latest.current = handler;
              useEffect(() => {
                if (!enabled) return;
                const token = {};
                globalThis.__authJourneyFixture.backHandlers.set(token, () => latest.current());
                return () => globalThis.__authJourneyFixture.backHandlers.delete(token);
              }, [enabled]);
                };`,
          loader: 'js',
          resolveDir: process.cwd(),
        }));
        builder.onResolve({ filter: /TextWizard$/ }, args => ({ path: args.path, namespace: 'journey-text-wizard' }));
        builder.onLoad({ filter: /.*/, namespace: 'journey-text-wizard' }, () => ({
          contents: `import React, { useEffect } from 'react';
            export const TextWizard = ({ text, onRevealed = () => {} }) => {
              useEffect(() => { onRevealed(); }, [text, onRevealed]);
              return React.createElement('span', null, text);
            };`,
          loader: 'js',
          resolveDir: process.cwd(),
        }));
        builder.onResolve({ filter: /DivineVoicePrompt$/ }, args => ({ path: args.path, namespace: 'journey-voice' }));
        builder.onLoad({ filter: /.*/, namespace: 'journey-voice' }, () => ({
          contents: 'export const DivineVoicePrompt = () => null;',
          loader: 'js',
        }));
      },
    }],
  });
  const mod = { exports: {} as any };
  new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
  const Journey = mod.exports.AuthenticationJourney;
  const container = document.getElementById('root')!;
  const callbacks = { onEnter: () => { calls.entered++; }, onSwitchToLogin: () => {} };
  saveJourney(newJourney('login'));
  let root = createRoot(container);

  const render = async () => act(async () => { root.render(<Journey mode="login" {...callbacks} />); });
  const triggerCheckpoint = async (position: number) => act(async () => {
    (globalThis as any).__journeyControllerFixture.trigger(position);
  });
  const setInput = async (label: string, value: string) => {
    const input = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
    assert.ok(input, `input "${label}" exists`);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, value);
      input.dispatchEvent(new dom.window.InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
    });
  };
  const submit = async () => act(async () => {
    container.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  const click = async (label: string) => {
    const button = Array.from(container.querySelectorAll('button')).find(item => item.textContent?.trim() === label);
    assert.ok(button, `button "${label}" exists`);
    await act(async () => { button!.click(); });
  };
  const pressBack = async () => {
    let handled = false;
    await act(async () => {
      handled = authJourneyFixture.dispatchBack();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    return handled;
  };
  try {
    await render();
    assert.equal(Array.from(container.querySelectorAll('button')).some(button => button.textContent?.trim() === 'Forgot Password?'), false);

    await triggerCheckpoint(CHECKPOINTS.email);
    assert.equal(container.querySelector<HTMLInputElement>('input[aria-label="Email address"]')?.value, '');
    assert.equal(Array.from(container.querySelectorAll('button')).some(button => button.textContent?.trim() === 'Forgot Password?'), false);
    await setInput('Email address', 'Seeker@Example.com');
    await submit();
    assert.equal(calls.requested.length, 0);
    await triggerCheckpoint(CHECKPOINTS.password);
    assert.equal(container.querySelector('[data-checkpoint="password"]') !== null, true);
    assert.equal(Array.from(container.querySelectorAll('button')).some(button => button.textContent?.trim() === 'Forgot Password?'), true);

    const controller = (globalThis as any).__journeyControllerFixture;
    const initialPlayCount = controller.playCount;
    await click('Forgot Password?');
    assert.deepEqual(calls.requested, ['seeker@example.com']);
    assert.match(container.textContent!, /If an account exists for s\*\*\*@example\.com/);
    assert.equal(container.querySelector('[data-checkpoint="password"]') !== null, true);
    assert.equal(controller.playCount, initialPlayCount);

    assert.equal(await pressBack(), true);
    assert.equal(calls.cancelled, 1);
    assert.equal(container.querySelector<HTMLInputElement>('input[aria-label="Password"]')?.value, '');
    currentTime += 61_000;
    await act(async () => { document.dispatchEvent(new dom.window.Event('visibilitychange')); });
    await click('Forgot Password?');
    assert.equal(calls.requested.length, 2);

    await setInput('Reset code', '11111111');
    await submit();
    assert.match(container.textContent!, /invalid or expired/);
    await setInput('Reset code', '12345678');
    await submit();
    assert.match(container.textContent!, /Create a new password/);

    await setInput('New password', 'newpass123');
    await setInput('Confirm new password', 'partial');
    assert.equal(await pressBack(), true);
    assert.equal(calls.cancelled, 2);
    assert.equal(container.querySelector('input[aria-label="New password"]'), null);
    assert.equal(container.querySelector<HTMLInputElement>('input[aria-label="Reset code"]')?.value, '');
    await click('Resend reset code');
    assert.equal(calls.requested.length, 3);
    await setInput('Reset code', '12345678');
    await submit();

    await setInput('New password', 'newpass123');
    await setInput('Confirm new password', 'different');
    await submit();
    assert.match(container.textContent!, /Passwords do not match/);
    assert.equal(calls.resets.length, 0);
    await setInput('Confirm new password', 'newpass123');
    await submit();
    assert.deepEqual(calls.resets, [{ email: 'seeker@example.com', password: 'newpass123' }]);
    assert.deepEqual(calls.verified, [
      { email: 'seeker@example.com', otp: '11111111' },
      { email: 'seeker@example.com', otp: '12345678' },
      { email: 'seeker@example.com', otp: '12345678' },
    ]);
    assert.match(container.textContent!, /Your password has been reset successfully\./);
    assert.equal(container.querySelector('[data-checkpoint="password"]') !== null, true);
    assert.equal(controller.playCount, initialPlayCount);
    assert.equal(container.querySelector<HTMLInputElement>('input[aria-label="Password"]')?.value, '');

    await setInput('Password', 'newpass123');
    await submit();
    assert.deepEqual(calls.logins, [{ email: 'seeker@example.com', password: 'newpass123' }]);
    await triggerCheckpoint(CHECKPOINTS.final);
    await submit();
    assert.equal(calls.entered, 1);
    assert.equal(localStorage.getItem(JOURNEY_KEY), null);

    await act(async () => { root.unmount(); });
    clearJourney();
    saveJourney(newJourney('login'));
    root = createRoot(container);
    await render();
    await triggerCheckpoint(CHECKPOINTS.email);
    assert.equal(container.querySelector<HTMLInputElement>('input[aria-label="Email address"]')?.value, '');
    assert.doesNotMatch(container.textContent!, /seeker@example\.com/i);

    await act(async () => { root.unmount(); });
    clearJourney();
    saveJourney(newJourney('register'));
    root = createRoot(container);
    await render();
    await triggerCheckpoint(CHECKPOINTS.email);
    await setInput('Email address', 'seeker@example.com');
    await submit();
    assert.equal(calls.registerRequested, 1);
    assert.equal(container.querySelector('[data-checkpoint="playing"]') !== null, true, 'the timeline resumes after the email request');

    await triggerCheckpoint(CHECKPOINTS.otp);
    assert.ok(container.querySelector<HTMLInputElement>('input[aria-label="Verification code"]'));
    await setInput('Verification code', '12345678');
    await submit();
    assert.equal(calls.registerVerified, 1);
    assert.equal(container.querySelector('[data-checkpoint="playing"]') !== null, true);

    await triggerCheckpoint(CHECKPOINTS.name);
    assert.match(container.textContent!, /What shall we call you\?/);
    await setInput('Your name', 'Seeker');
    await submit();
    assert.equal(container.querySelector('[data-checkpoint="playing"]') !== null, true);

    await triggerCheckpoint(CHECKPOINTS.mobile);
    assert.equal(container.querySelector<HTMLInputElement>('input[aria-label="Mobile number"]')?.type, 'tel');
    await setInput('Mobile number', '9876543210');
    await submit();
    assert.equal(container.querySelector('[data-checkpoint="playing"]') !== null, true);

    await triggerCheckpoint(CHECKPOINTS.password);
    await setInput('Password', 'securepass123');
    await submit();
    assert.equal(calls.registrationCompleted, 1);
    assert.equal(container.querySelector('[data-checkpoint="playing"]') !== null, true);

    await triggerCheckpoint(CHECKPOINTS.final);
    assert.match(container.textContent!, /Start your journey\./);
    await submit();
    assert.equal(calls.entered, 2);
  } finally {
    await act(async () => { root.unmount(); });
    dom.window.close();
    Date.now = originalNow;
    delete (globalThis as any).__authJourneyFixture;
    delete (globalThis as any).__journeyControllerFixture;
    delete (globalThis as any).Audio;
  }
});
