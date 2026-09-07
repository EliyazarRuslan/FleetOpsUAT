'use client';

/**
 * Registers the offline service worker (`/sw.js`) once on mount.
 *
 * Renders nothing. Guarded so it is a no-op during SSR, in browsers without
 * service-worker support, and outside production builds — dev (Turbopack)
 * serves unhashed, mutable chunk URLs, so a caching worker there would hand
 * out stale code on every edit. Registration failures are swallowed — the
 * app must stay usable even if the SW cannot install (e.g. unsupported
 * context). Offline behaviour is verified against `next build && next start`.
 */

import { useEffect } from 'react';

export default function ServiceWorkerRegister(): null {
  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup -- every listener IS cleaned up: they attach inside the async register() .then and push their detach fns into `detachers`, which the returned cleanup runs; the analyzer can't trace through the promise
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    // Dev (Turbopack) serves unhashed, mutable chunk URLs — a caching worker
    // would hand out stale code. Offline behaviour is verified against
    // `next build && next start`.
    if (process.env.NODE_ENV !== 'production') {
      return;
    }

    // Everything the async registration wires up is removed on unmount:
    // the `cancelled` flag stops late .then() work, and the listener pair is
    // tracked so cleanup can detach from the long-lived registration object.
    let cancelled = false;
    // Every listener the async registration wires up registers a detach here
    // so unmount can unwind them all (updatefound on the long-lived
    // registration, statechange on each installing worker).
    const detachers: Array<() => void> = [];

    const register = () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then((registration) => {
          if (cancelled) return;
          registration.update().catch(() => undefined);

          const onUpdateFound = () => {
            const worker = registration.installing;
            if (!worker) return;
            const onStateChange = () => {
              if (worker.state === 'activated' && navigator.serviceWorker.controller) {
                window.location.reload();
              }
            };
            worker.addEventListener('statechange', onStateChange);
            detachers.push(() => worker.removeEventListener('statechange', onStateChange));
          };
          registration.addEventListener('updatefound', onUpdateFound);
          detachers.push(() => registration.removeEventListener('updatefound', onUpdateFound));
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
    }
    return () => {
      cancelled = true;
      window.removeEventListener('load', register);
      for (const detach of detachers) detach();
    };
  }, []);

  return null;
}
