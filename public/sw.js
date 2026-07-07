/*
 * FleetOps Mobile service worker (Module G — offline foundation).
 *
 * Minimal + safe. Network-first for page navigations under /m so the app shell
 * survives a dropped connection (falls back to the last good cached page).
 * Static same-origin GET assets are cached opportunistically. Writes (POST/
 * PUT/PATCH/DELETE) and API calls are NEVER cached — the IndexedDB offline
 * queue handles replaying those.
 */

const CACHE = 'fleetops-shell-v2';
const OFFLINE_FALLBACK = '/m';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(OFFLINE_FALLBACK))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

function isJsChunk(pathname) {
  return pathname.startsWith('/_next/static/chunks/') || pathname.endsWith('.js');
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only handle same-origin GETs. Writes / cross-origin pass straight through.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API traffic — the offline queue owns writes; reads stay live.
  if (url.pathname.startsWith('/api/')) return;

  // JS chunks and RSC payloads change every deploy — always fetch from network.
  if (isJsChunk(url.pathname)) {
    event.respondWith(fetch(request));
    return;
  }

  // Skip other Next.js internals that must stay fresh.
  if (url.pathname.startsWith('/_next/') && !url.pathname.includes('/static/')) return;
  if (url.searchParams.has('_rsc')) return;

  // Network-first for navigations: keep the freshest page, fall back to cache.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
          return response;
        })
        .catch(() =>
          caches
            .match(request)
            .then((cached) => cached || caches.match(OFFLINE_FALLBACK))
            .then((cached) => cached || Response.error()),
        ),
    );
    return;
  }

  // Static assets: serve from cache when present, otherwise fetch + populate.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => cached || Response.error());
    }),
  );
});
