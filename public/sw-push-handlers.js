/*
 * Job alerts (Web Push) — shared by both service workers:
 *   - sw.js       (offline worker, LAN hosts) loads this via importScripts
 *   - sw-push.js  (alerts-only worker, App Proxy host, no caching)
 *
 * The payload is JSON from src/server/notifications/push.ts:
 *   { title, body, url, tag, badge }
 * `url` is always an in-app /m path; anything else opens /m.
 */

function fleetopsSafeUrl(url) {
  return typeof url === 'string' && url.startsWith('/m') ? url : '/m';
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // Not JSON — show the raw text.
    data = { title: 'FleetOps', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'FleetOps';
  const url = fleetopsSafeUrl(data.url);
  const show = self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/icons/fleetops-192.png',
    badge: '/icons/badge-96.png',
    tag: data.tag || undefined,
    renotify: Boolean(data.tag),
    vibrate: [180, 80, 180, 80, 320],
    timestamp: Date.now(),
    data: { url },
    actions: [{ action: 'open', title: 'Open job' }],
  });
  // Home-screen icon badge (iOS 16.4+ home-screen apps, installed Android).
  const badge = typeof data.badge === 'number' && self.navigator && 'setAppBadge' in self.navigator
    ? self.navigator.setAppBadge(data.badge).catch(() => undefined)
    : Promise.resolve();
  // Tell any open FleetOps screen to refresh its bell straight away.
  const tell = self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const client of list) client.postMessage({ type: 'fleetops:notification', url });
  });
  event.waitUntil(Promise.all([show, badge, tell]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = fleetopsSafeUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      // Reuse an open FleetOps screen when there is one.
      for (const client of list) {
        if (new URL(client.url).pathname.startsWith('/m') && 'focus' in client) {
          return client.focus().then((c) => (c && 'navigate' in c ? c.navigate(url) : undefined));
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
