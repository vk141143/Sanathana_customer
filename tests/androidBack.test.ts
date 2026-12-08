import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dispatchAndroidBack,
  registerAndroidBackHandler,
  resolveAppBackAction,
  shouldInstallAndroidBackListener,
} from '../src/lib/androidBack';

const home = {
  exitConfirmationOpen: false,
  appOverlayOpen: false,
  authenticationOpen: false,
  splashOpen: false,
  templeMapOpen: false,
  currentTab: 'home',
  previousTab: null,
  festivalDetailOpen: false,
  loggedIn: true,
  historyState: { tab: 'home' },
};

test('Android back dispatch prioritizes the latest topmost handler and unregisters cleanly', () => {
  const calls: string[] = [];
  const removeScreen = registerAndroidBackHandler(() => { calls.push('screen'); return true; }, 500);
  const removeModal = registerAndroidBackHandler(() => { calls.push('modal'); return true; }, 900);
  try {
    assert.equal(dispatchAndroidBack(), true);
    assert.deepEqual(calls, ['modal']);
    removeModal();
    assert.equal(dispatchAndroidBack(), true);
    assert.deepEqual(calls, ['modal', 'screen']);
  } finally {
    removeScreen();
    removeModal();
  }
});

test('root back decisions prefer overlays and nested destinations before tab and exit actions', () => {
  assert.equal(resolveAppBackAction({ ...home, appOverlayOpen: true }), 'close-overlay');
  assert.equal(resolveAppBackAction({ ...home, historyState: { tab: 'music', musicRoute: { screen: 'albums' } } }), 'navigate-nested-back');
  assert.equal(resolveAppBackAction({ ...home, currentTab: 'library', previousTab: 'explore' }), 'return-to-previous-tab');
  assert.equal(resolveAppBackAction({ ...home, currentTab: 'library' }), 'return-home');
  assert.equal(resolveAppBackAction(home), 'confirm-exit');
  assert.equal(resolveAppBackAction({ ...home, exitConfirmationOpen: true }), 'dismiss-exit-confirmation');
});

test('native back is installed only on Android and content detail returns to its parent', () => {
  assert.equal(shouldInstallAndroidBackListener('android'), true);
  assert.equal(shouldInstallAndroidBackListener('web'), false);
  assert.equal(resolveAppBackAction({
    ...home,
    currentTab: 'festivals',
    festivalDetailOpen: true,
  }), 'return-to-festival-list');
});

test('browser back remains outside the native back dispatcher', () => {
  assert.equal(shouldInstallAndroidBackListener('web'), false);
});
