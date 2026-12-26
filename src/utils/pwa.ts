type PwaUpdateListener = (updateAvailable: boolean) => void;

let registeredOnce = false;
let waitingWorker: ServiceWorker | null = null;
let reloadRequestedByUser = false;
let updateCheckIntervalId: number | null = null;
const listeners = new Set<PwaUpdateListener>();

function notifyListeners(available: boolean): void {
  listeners.forEach((cb) => cb(available));
}

function trackWaitingWorker(worker: ServiceWorker | null): void {
  waitingWorker = worker;
  notifyListeners(Boolean(worker));
}

export function subscribePwaUpdate(listener: PwaUpdateListener): () => void {
  listeners.add(listener);
  listener(Boolean(waitingWorker));
  return () => {
    listeners.delete(listener);
  };
}

export function dismissPwaUpdate(): void {
  notifyListeners(false);
}

/**
 * Triggers safe service-worker activation only when the user explicitly requests it,
 * avoiding unexpected reloads mid-attendance submission.
 */
export function applyPwaUpdate(): void {
  if (!waitingWorker) {
    window.location.reload();
    return;
  }
  reloadRequestedByUser = true;
  waitingWorker.postMessage({ type: 'SKIP_WAITING' });
}

/**
 * Idempotent registration of /sw.js with update discovery and zero duplicate listeners.
 */
export function registerRepzServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (registeredOnce) return;

  // Register in production builds or on localhost/127.0.0.1 for local PWA verification
  const isLocalhost =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';
  if (!import.meta.env.PROD && !isLocalhost) return;

  registeredOnce = true;

  const onLoad = async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
      });

      if (registration.waiting && navigator.serviceWorker.controller) {
        trackWaitingWorker(registration.waiting);
      }

      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;

        installing.addEventListener('statechange', () => {
          if (
            installing.state === 'installed' &&
            navigator.serviceWorker.controller
          ) {
            trackWaitingWorker(registration.waiting || installing);
          }
        });
      });

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloadRequestedByUser) {
          reloadRequestedByUser = false;
          window.location.reload();
        }
      });

      // Periodically check for updated builds (every 30 mins) without disturbing active tabs
      if (updateCheckIntervalId === null) {
        updateCheckIntervalId = window.setInterval(() => {
          void registration.update().catch(() => {
            // ignore offline update check failures
          });
        }, 30 * 60 * 1000);
      }
    } catch (err) {
      console.warn('Service worker registration failed:', err);
    }
  };

  if (document.readyState === 'complete') {
    void onLoad();
  } else {
    window.addEventListener('load', () => void onLoad(), { once: true });
  }
}
