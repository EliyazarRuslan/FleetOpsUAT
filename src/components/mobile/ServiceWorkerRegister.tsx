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
 *
 * Entra App Proxy pilot: do NOT register a SW on `*.msappproxy.net`. The
 * worker's skipWaiting + page reload-on-activate loop, combined with App
 * Proxy latency on navigations, presents as a post-login blink/refresh loop.
 * Existing registrations are unregistered so already-affected phones recover
 * without a manual "Clear site data". The alerts-only worker (/sw-push.js,
 * registered by the bell) is kept — it has no fetch handler and never reloads.
 */

import { useEffect } from 'react';
import { isAppProxyHost, isPushOnlyRegistration } from '@/lib/mobile/pushClient';

export default function ServiceWorkerRegister(): null {
  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup -- every listener IS cleaned up: they attach inside the async register() .then and push their detach fns into `detachers`, which the returned cleanup runs; the analyzer can't trace through the promise
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    // App Proxy / internal alias: tear down any prior worker and skip install.
    if (isAppProxyHost(window.location.hostname)) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.flatMap((r) => (isPushOnlyRegistration(r) ? [] : [r.unregister()]))))
        .catch(() => undefined);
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
    // At most one forced reload per tab after a waiting worker takes over.
    // Reloading on every `activated` event (previous behaviour) races with
    // skipWaiting/clients.claim and looks like a post-login blink loop.
    let reloadedForController = false;

    const onControllerChange = () => {
      if (cancelled || reloadedForController) return;
      reloadedForController = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    detachers.push(() =>
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange),
    );

    const register = () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then((registration) => {
          if (cancelled) return;
          // Quiet update check — do not reload from statechange; wait for
          // controllerchange after skipWaiting so we only reload once.
          registration.update().catch(() => undefined);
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
