'use client';

/**
 * Always-mounted (login + app) teardown for Entra App Proxy hosts.
 * ServiceWorkerRegister only mounts inside the authenticated shell, so a
 * previously-installed worker can keep controlling /m/login and cause a
 * navigation blink before sign-in completes.
 */

import { useEffect } from 'react';

function isAppProxyHost(hostname: string): boolean {
  return hostname.endsWith('.msappproxy.net') || hostname.endsWith('.internal');
}

export default function AppProxyServiceWorkerTeardown(): null {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    if (!isAppProxyHost(window.location.hostname)) return;
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => undefined);
  }, []);
  return null;
}
