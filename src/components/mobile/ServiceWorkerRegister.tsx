'use client';

/**
 * Registers the offline service worker (`/sw.js`) once on mount.
 *
 * Renders nothing. Guarded so it is a no-op during SSR or in browsers without
 * service-worker support. Registration failures are swallowed — the app must
 * stay usable even if the SW cannot install (e.g. unsupported context).
 */

import { useEffect } from 'react';

export default function ServiceWorkerRegister(): null {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    const register = () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then((registration) => {
          registration.update().catch(() => undefined);

          registration.addEventListener('updatefound', () => {
            const worker = registration.installing;
            if (!worker) return;
            worker.addEventListener('statechange', () => {
              if (worker.state === 'activated' && navigator.serviceWorker.controller) {
                window.location.reload();
              }
            });
          });
        })
        .catch(() => {
          // Non-fatal: offline page caching simply won't be available.
        });
    };

    // Defer until the page has loaded so SW install never competes with
    // first paint / hydration.
    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
      return () => window.removeEventListener('load', register);
    }
  }, []);

  return null;
}
