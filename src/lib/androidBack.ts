import { useEffect, useRef } from 'react';

export type AndroidBackHandler = () => boolean;
export type AppBackAction =
  | 'dismiss-exit-confirmation'
  | 'close-overlay'
  | 'close-temple-map'
  | 'navigate-nested-back'
  | 'return-to-festival-list'
  | 'return-to-previous-tab'
  | 'return-home'
  | 'confirm-exit'
  | 'ignore';

export interface AppBackContext {
  exitConfirmationOpen: boolean;
  appOverlayOpen: boolean;
  authenticationOpen: boolean;
  splashOpen: boolean;
  templeMapOpen: boolean;
  currentTab: string;
  previousTab: string | null;
  festivalDetailOpen: boolean;
  loggedIn: boolean;
  historyState: unknown;
}

export function resolveAppBackAction(context: AppBackContext): AppBackAction {
  if (context.exitConfirmationOpen) return 'dismiss-exit-confirmation';
  if (context.appOverlayOpen) return 'close-overlay';
  if (context.authenticationOpen || context.splashOpen) return 'ignore';
  if (context.templeMapOpen) return 'close-temple-map';

  const historyState = context.historyState && typeof context.historyState === 'object'
    ? context.historyState as Record<string, unknown>
    : {};
  const musicRoute = historyState.musicRoute;
  const hasNestedMusicRoute = !!musicRoute && typeof musicRoute === 'object' &&
    (musicRoute as Record<string, unknown>).screen !== 'home';
  if (historyState.sourceInfoTrackId || historyState.globalAudioPlayer || hasNestedMusicRoute ||
    historyState.sadhanaPractice || historyState.sadhanaView || historyState.fromFestivalList) {
    return 'navigate-nested-back';
  }
  if (context.currentTab === 'festivals' && context.festivalDetailOpen) return 'return-to-festival-list';
  if (context.currentTab !== 'home' && context.loggedIn) {
    return context.previousTab && context.previousTab !== context.currentTab
      ? 'return-to-previous-tab'
      : 'return-home';
  }
  if (context.currentTab === 'home' && context.loggedIn) return 'confirm-exit';
  return 'ignore';
}

export function shouldInstallAndroidBackListener(platform: string): boolean {
  return platform === 'android';
}

interface HandlerRegistration {
  handler: AndroidBackHandler;
  priority: number;
  sequence: number;
}

const handlers = new Map<number, HandlerRegistration>();
let nextId = 0;
let sequence = 0;

export function registerAndroidBackHandler(handler: AndroidBackHandler, priority = 0): () => void {
  const id = ++nextId;
  handlers.set(id, { handler, priority, sequence: ++sequence });
  return () => { handlers.delete(id); };
}

export function dispatchAndroidBack(): boolean {
  const ordered = [...handlers.values()].sort((left, right) =>
    right.priority - left.priority || right.sequence - left.sequence
  );
  for (const registration of ordered) {
    if (registration.handler()) return true;
  }
  return false;
}

export function useAndroidBackHandler(
  handler: AndroidBackHandler,
  enabled = true,
  priority = 0,
): void {
  const latestHandler = useRef(handler);
  latestHandler.current = handler;

  useEffect(() => {
    if (!enabled) return;
    return registerAndroidBackHandler(() => latestHandler.current(), priority);
  }, [enabled, priority]);
}
