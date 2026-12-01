/*
 * FleetOps alerts-only service worker — used where the offline worker is
 * switched off (Entra App Proxy host, see ServiceWorkerRegister.tsx). It has
 * NO fetch handler and never claims open pages, so it cannot slow or reload
 * navigations (the cause of the App Proxy login blink loop). It only shows
 * job alerts.
 */
importScripts('/sw-push-handlers.js');

self.addEventListener('install', () => {
  self.skipWaiting();
});
