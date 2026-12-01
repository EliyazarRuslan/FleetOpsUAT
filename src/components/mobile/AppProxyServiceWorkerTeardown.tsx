'use client';

/**
 * Always-mounted (login + app) teardown for Entra App Proxy hosts.
 * ServiceWorkerRegister only mounts inside the authenticated shell, so a
 * previously-installed worker can keep controlling /m/login and cause a
 * navigation blink before sign-in completes. The alerts-only worker
 * (/sw-push.js — no fetch handler, never reloads) is kept: it is how job
 * alerts reach phones on this host.
 */

import { useEffect } from 'react';
import { isAppProxyHost, isPushOnlyRegistration } from '@/lib/mobile/pushClient';

export default function AppProxyServiceWorkerTeardown(): null {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    if (!isAppProxyHost(window.location.hostname)) return;
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.flatMap((r) => (isPushOnlyRegistration(r) ? [] : [r.unregister()]))))
      .catch(() => undefined);
  }, []);
  return null;
}
