/*
 * FleetOps Mobile service worker (Module G — offline foundation, phase 1).
 *
 * Strategy summary:
 *  - Navigations under /m: network-first, fall back to the cached page, then
 *    to a precached core route. Core routes are precached on install so a
 *    cold offline start lands on a real screen.
 *  - /_next/static/** (hashed build assets): network-first WITH cache
 *    fallback. Network-first keeps dev/HMR and fresh deploys correct; the
 *    fallback is what lets the app boot offline when the browser HTTP cache
 *    has evicted a chunk. The cache is bounded (oldest entries trimmed).
 *  - Other same-origin static GETs: cache-first, populate on miss.
 *  - /api/** and every non-GET: never touched. The IndexedDB offline queue
 *    owns writes; reads are cached by React Query (persisted to IndexedDB).
 */

const SHELL_CACHE = 'fleetops-shell-v4';
const STATIC_CACHE = 'fleetops-static-v1';
const KNOWN_CACHES = [SHELL_CACHE, STATIC_CACHE];

/** Screens precached on install so offline navigation has real targets. */
const PRECACHE_ROUTES = [
  '/m',
  '/m/login',
  '/m/assignments',
  '/m/recoveries',
  '/m/claims',
  '/m/rentals',
  '/m/vouchers',
];
const OFFLINE_FALLBACK = '/m/assignments';

/** Upper bound on cached build assets (each deploy adds new hashed files). */
const STATIC_CACHE_MAX_ENTRIES = 300;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      // Add individually: one 404 must not abort the whole precache.
      Promise.all(PRECACHE_ROUTES.map((route) => cache.add(route).catch(() => undefined))),
    ),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.flatMap((key) => (KNOWN_CACHES.includes(key) ? [] : [caches.delete(key)]))),
      )
      .then(() => self.clients.claim()),
  );
});

/** Store a successful same-origin response; never throws. */
function putInCache(cacheName, request, response) {
  if (!response || response.status !== 200 || response.type !== 'basic') return Promise.resolve();
  const copy = response.clone();
  return caches
    .open(cacheName)
    .then((cache) => cache.put(request, copy))
    .catch(() => undefined);
}

/** Drop the oldest entries once a cache grows past `max`. */
function trimCache(cacheName, max) {
  return caches
    .open(cacheName)
    .then((cache) =>
      cache.keys().then((keys) => {
        if (keys.length <= max) return undefined;
        return Promise.all(keys.slice(0, keys.length - max).map((key) => cache.delete(key)));
      }),
    )
    .catch(() => undefined);
}

/** Fresh from the network when possible; cached copy when the network fails. */
function networkFirst(request, cacheName, onMiss) {
  return fetch(request)
    .then((response) => {
      putInCache(cacheName, request, response).then(() => {
        if (cacheName === STATIC_CACHE) trimCache(STATIC_CACHE, STATIC_CACHE_MAX_ENTRIES);
      });
      return response;
    })
    .catch(() => caches.match(request).then((cached) => cached || onMiss()));
}

/** Cached copy when present; otherwise fetch and populate. */
function cacheFirst(request, cacheName) {
  return caches.match(request).then((cached) => {
    if (cached) return cached;
    return fetch(request).then((response) => {
      putInCache(cacheName, request, response);
      return response;
    });
  });
}

/** Offline navigation fallback: same path without query, then the default screen. */
function navigationFallback(url) {
  return caches
    .match(url.pathname)
    .then((byPath) => byPath || caches.match(OFFLINE_FALLBACK))
    .then((cached) => cached || Response.error());
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only same-origin GETs. Writes / cross-origin pass straight through.
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API traffic — the offline queue owns writes; React Query owns reads.
  if (url.pathname.startsWith('/api/')) return;

  // Hashed build assets: fresh when online, cached when the network is gone.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(networkFirst(request, STATIC_CACHE, () => Response.error()));
    return;
  }

  // Other Next.js internals (RSC payloads, HMR, image optimizer) must stay live.
  // A failed RSC fetch makes the router hard-navigate, which lands in the
  // navigation branch below and gets the cached shell.
  if (url.pathname.startsWith('/_next/')) return;
  if (url.searchParams.has('_rsc')) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, SHELL_CACHE, () => navigationFallback(url)));
    return;
  }

  event.respondWith(cacheFirst(request, STATIC_CACHE));
});
