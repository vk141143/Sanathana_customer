export const HOME_NOTIFICATION_REFRESH_INTERVAL_MS = 30_000;

type RefreshEnvironment = {
  document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
  setInterval: (callback: () => void, delay: number) => number;
  clearInterval: (id: number) => void;
};

export function startHomeNotificationRefresh(
  refresh: () => Promise<number>,
  onCount: (count: number) => void,
  onError: (error: unknown) => void,
  environment: RefreshEnvironment = {
    document,
    setInterval: (callback, delay) => window.setInterval(callback, delay),
    clearInterval: id => window.clearInterval(id),
  },
): () => void {
  let active = true;
  let inFlight: Promise<void> | null = null;

  const runRefresh = (): Promise<void> => {
    if (!active) return Promise.resolve();
    if (inFlight) return inFlight;

    let request: Promise<void>;
    request = Promise.resolve()
      .then(refresh)
      .then(count => {
        if (active) onCount(count);
      })
      .catch(error => {
        if (active) onError(error);
      })
      .finally(() => {
        if (inFlight === request) inFlight = null;
      });
    inFlight = request;
    return request;
  };

  const handleVisibilityChange = () => {
    if (environment.document.visibilityState === 'visible') void runRefresh();
  };

  environment.document.addEventListener('visibilitychange', handleVisibilityChange);
  const interval = environment.setInterval(
    () => { void runRefresh(); },
    HOME_NOTIFICATION_REFRESH_INTERVAL_MS,
  );
  void runRefresh();

  return () => {
    active = false;
    environment.document.removeEventListener('visibilitychange', handleVisibilityChange);
    environment.clearInterval(interval);
  };
}
