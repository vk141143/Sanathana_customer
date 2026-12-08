import { KeepAwake } from '@capacitor-community/keep-awake';
import { Capacitor } from '@capacitor/core';

export function keepScreenAwake(): () => void {
  return Capacitor.isNativePlatform() ? keepNativeScreenAwake() : keepBrowserScreenAwake();
}

function keepNativeScreenAwake(): () => void {
  let active = true;
  let requestPending = false;
  let held = false;
  let generation = 0;
  let releasePending = Promise.resolve();

  const release = () => {
    generation++;
    if (!held) return;
    held = false;
    releasePending = releasePending.then(() => KeepAwake.allowSleep()).catch(error => {
      console.warn('[screen-wake-lock] Could not release the native screen wake lock.', error);
    });
  };

  const acquire = async () => {
    if (!active || requestPending || held || document.visibilityState !== 'visible') return;
    requestPending = true;
    const requestGeneration = generation;
    try {
      await releasePending;
      if (!active || document.visibilityState !== 'visible' || requestGeneration !== generation) return;
      await KeepAwake.keepAwake();
      if (!active || document.visibilityState !== 'visible' || requestGeneration !== generation) {
        releasePending = releasePending.then(() => KeepAwake.allowSleep()).catch(error => {
          console.warn('[screen-wake-lock] Could not release the native screen wake lock.', error);
        });
      } else held = true;
    } catch (error) {
      if (active) console.warn('[screen-wake-lock] Could not keep the native screen awake.', error);
    } finally {
      requestPending = false;
      if (active && document.visibilityState === 'visible' && !held && requestGeneration !== generation) void acquire();
    }
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') void acquire();
    else release();
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  void acquire();
  return () => {
    active = false;
    document.removeEventListener('visibilitychange', onVisibilityChange);
    release();
  };
}

function keepBrowserScreenAwake(): () => void {
  if (typeof navigator === 'undefined' || !navigator.wakeLock) {
    console.warn('[screen-wake-lock] Screen Wake Lock API is unavailable.');
    return () => {};
  }

  const wakeLockApi = navigator.wakeLock;
  let active = true;
  let requestPending = false;
  let sentinel: WakeLockSentinel | null = null;

  const release = (lock: WakeLockSentinel) => {
    if (lock.released) return;
    void lock.release().catch(error => {
      console.warn('[screen-wake-lock] Could not release the screen wake lock.', error);
    });
  };

  const releaseCurrent = () => {
    const lock = sentinel;
    sentinel = null;
    if (lock) release(lock);
  };

  const acquire = async () => {
    if (!active || requestPending || sentinel || document.visibilityState !== 'visible') return;
    requestPending = true;
    try {
      const lock = await wakeLockApi.request('screen');
      if (!active || document.visibilityState !== 'visible') {
        release(lock);
        return;
      }
      sentinel = lock;
      lock.addEventListener('release', () => {
        if (sentinel === lock) sentinel = null;
      }, { once: true });
    } catch (error) {
      if (active) console.warn('[screen-wake-lock] Could not keep the screen awake.', error);
    } finally {
      requestPending = false;
    }
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') void acquire();
    else releaseCurrent();
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  void acquire();

  return () => {
    active = false;
    document.removeEventListener('visibilitychange', onVisibilityChange);
    releaseCurrent();
  };
}
