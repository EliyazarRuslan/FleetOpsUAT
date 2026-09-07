/*
 * FleetOps Mobile service worker (Module G — offline foundation, phase 1).
 *
 * Strategy summary:
 *  - Navigations under /m: network-first with a deadline, falling back to a
 *    cached copy of the same path, then to a precached core route. Core
 *    routes are precached on install AND re-synced on activate so a cold
 *    offline start lands on a real screen. Navigations outside /m pass
 *    straight through — this worker owns the /m surface only.
 *  - /_next/static/** (hashed build assets), across the whole origin:
 *    cache-first, cache populated only from responses whose Cache-Control
 *    says `immutable` (these paths are content-hashed, so the URL itself
 *    already guarantees freshness — there is no correctness reason to ever
 *    go to the network first). Both caches are bounded (oldest entries
 *    trimmed periodically).
 *  - Other same-origin static GETs: cache-first, populate on miss.
 *  - /api/**, /uploads/** (media), and every non-GET: never touched. The
 *    IndexedDB offline queue owns writes; reads are cached by React Query
 *    (persisted to IndexedDB); uploads can be large and are served by the
 *    SharePoint-mapped rewrite, not something this worker should retain.
 *  - Background Sync: a `sync` event (tag `fleetops-flush`, phase 2b) replays
 *    the offline queue directly from the worker using a bearer token mirrored
 *    into IndexedDB, so queued writes still send after the tab is closed.
 */

/**
 * Bump when precached markup must be force-refreshed on installed clients —
 * a redeploy that leaves sw.js byte-identical does NOT re-run `install`.
 */
const SHELL_CACHE = 'fleetops-shell-v5';
const STATIC_CACHE = 'fleetops-static-v2';
const KNOWN_CACHES = [SHELL_CACHE, STATIC_CACHE];

/**
 * Screens precached on install (and re-synced on activate) so offline
 * navigation has real targets. Keep in sync with the core screens under
 * src/app/m/(app)/ — add new top-level screens here.
 */
const PRECACHE_ROUTES = [
  '/m',
  '/m/login',
  '/m/assignments',
  '/m/recoveries',
  '/m/claims',
  '/m/rentals',
  '/m/vouchers',
  '/m/sync',
];
const OFFLINE_FALLBACK = '/m/assignments';

/**
 * Absolute URLs of the precached routes — inserted into SHELL_CACHE first,
 * so without protection they'd be the first entries `trimCache` slices off
 * once a phone's dynamic /m/recoveries/job/* history pushes past the cap.
 */
const PROTECTED_SHELL_URLS = new Set(PRECACHE_ROUTES.map((r) => new URL(r, self.location.origin).href));

/** Upper bound on cached build assets (each deploy adds new hashed files). */
const STATIC_CACHE_MAX_ENTRIES = 300;
/** Upper bound on cached shell pages (one entry per distinct /m path visited). */
const SHELL_CACHE_MAX_ENTRIES = 40;

/** Navigations: how long to wait for the network before serving a cached copy. */
const NAV_TIMEOUT_MS = 4000;

/** How often (in puts) to run the trim pass — avoids reading the whole cache index on every response. */
const TRIM_EVERY = 20;
const putCounts = { [SHELL_CACHE]: 0, [STATIC_CACHE]: 0 };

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
      // Claim first — precaching hits the network and must not delay
      // controlling the page on a dead link.
      .then(() => self.clients.claim())
      .then(() =>
        // Refresh the core-route markup on every worker update (install
        // already did it for the very first version; activate covers
        // upgrades where the shell cache survived). NOTE: a redeploy that
        // leaves sw.js byte-identical runs neither install nor activate —
        // bump SHELL_CACHE to force a refresh; see the constant's comment.
        caches
          .open(SHELL_CACHE)
          .then((cache) =>
            Promise.all(PRECACHE_ROUTES.map((route) => cache.add(route).catch(() => undefined))),
          ),
      )
      .then(() =>
        Promise.all([
          trimCache(SHELL_CACHE, SHELL_CACHE_MAX_ENTRIES, PROTECTED_SHELL_URLS),
          trimCache(STATIC_CACHE, STATIC_CACHE_MAX_ENTRIES),
        ]),
      ),
  );
});

/** Store a successful same-origin response under `key` (a Request or a string path); never throws. */
function putInCache(cacheName, key, response) {
  if (!response || response.status !== 200 || response.type !== 'basic') return Promise.resolve();
  // Build assets are only worth keeping when content-hashed (`immutable`);
  // other static files cache normally.
  const pathname = new URL(typeof key === 'string' ? key : key.url, self.location.origin).pathname;
  if (pathname.startsWith('/_next/static/') && !(response.headers.get('Cache-Control') || '').includes('immutable')) {
    return Promise.resolve();
  }
  const copy = response.clone();
  return caches
    .open(cacheName)
    .then((cache) => cache.put(key, copy))
    .catch(() => undefined);
}

/**
 * Drop the oldest entries once a cache grows past `max`. The Cache Storage
 * spec guarantees `cache.keys()` returns insertion order, and `cache.put`
 * re-appends an existing key to the end — so as long as `networkFirst` keeps
 * re-putting on every fresh network hit, this trim behaves like LRU. Skipping
 * the re-put on a hit would turn it back into plain FIFO.
 *
 * `protectedUrls` (a Set of absolute URLs, or undefined) is excluded from
 * eviction candidates — used to keep the precached core routes in
 * SHELL_CACHE even though they were the first entries inserted.
 */
function trimCache(cacheName, max, protectedUrls) {
  return caches
    .open(cacheName)
    .then((cache) =>
      cache.keys().then((keys) => {
        const excess = keys.length - max;
        if (excess <= 0) return undefined;
        const victims = protectedUrls ? keys.filter((key) => !protectedUrls.has(key.url)) : keys;
        return Promise.all(victims.slice(0, excess).map((key) => cache.delete(key)));
      }),
    )
    .catch(() => undefined);
}

/** Trim only every `TRIM_EVERY`th put for a given cache, instead of on every response. */
function maybeTrim(cacheName) {
  putCounts[cacheName] = (putCounts[cacheName] || 0) + 1;
  if (putCounts[cacheName] % TRIM_EVERY !== 0) return Promise.resolve();
  if (cacheName === SHELL_CACHE) return trimCache(SHELL_CACHE, SHELL_CACHE_MAX_ENTRIES, PROTECTED_SHELL_URLS);
  return trimCache(STATIC_CACHE, STATIC_CACHE_MAX_ENTRIES);
}

/**
 * Network-first with a deadline: if the network has not answered within `ms`
 * AND a cached copy exists, serve the cache (the network response, when it
 * eventually arrives, still refreshes the cache via `event.waitUntil`). With
 * nothing cached we keep waiting for the network — a slow answer beats none.
 */
function networkFirst(event, request, cacheName, cacheKey, ms, onMiss) {
  const networkPromise = fetch(request).then((response) => {
    // Navigations use `redirect: 'manual'`, so a 3xx arrives as an
    // opaqueredirect with `ok === false` — that's not an error to swallow
    // with a cached page, it must pass through so the browser follows it.
    if (!response.ok && response.type !== 'opaqueredirect') {
      // 404/5xx: prefer a good cached copy over an error document.
      return caches.match(cacheKey).then((cached) => cached || response);
    }
    // Safe to call even after the timeout path below has already resolved
    // the outer promise: the browser only needs one pending `waitUntil` to
    // keep the worker alive, and that timeout path's own
    // `event.waitUntil(networkPromise.catch(...))` already covers this same
    // chain — do not remove that line when touching the timer below.
    event.waitUntil(putInCache(cacheName, cacheKey, response).then(() => maybeTrim(cacheName)));
    return response;
  });

  const fallback = () => caches.match(cacheKey).then((cached) => cached || onMiss());

  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      caches.match(cacheKey).then((cached) => {
        if (cached && !settled) {
          settled = true;
          // Keep the worker alive so the late network response still lands in the cache.
          event.waitUntil(networkPromise.catch(() => undefined));
          resolve(cached);
        }
      });
    }, ms);
    networkPromise
      .then((response) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve(response);
        }
      })
      .catch(() => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          fallback().then(resolve);
        }
      });
  });
}

/** Cached copy when present; otherwise fetch, populate, and trim periodically. */
function cacheFirst(event, request, cacheName) {
  return caches.match(request).then((cached) => {
    if (cached) return cached;
    return fetch(request)
      .then((response) => {
        if (response.ok) {
          event.waitUntil(putInCache(cacheName, request, response).then(() => maybeTrim(cacheName)));
        }
        return response;
      })
      .catch(() => Response.error());
  });
}

/**
 * Offline navigation fallback: cached copy of the same path (the shell cache
 * is keyed by pathname only, dropping the query string — see the navigation
 * branch below; this is semantically fine because /m screens read their
 * params client-side via useSearchParams), then the default core screen.
 */
function navigationFallback(url) {
  return caches
    .match(url.pathname)
    .then((byPath) => byPath || caches.match(OFFLINE_FALLBACK))
    .then((cached) => cached || Response.error());
}

/** Does this worker own navigations for this path? Only the /m surface. */
function isMobilePath(pathname) {
  return pathname === '/m' || pathname.startsWith('/m/');
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only same-origin GETs. Writes / cross-origin pass straight through.
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API traffic — the offline queue owns writes; React Query owns reads.
  if (url.pathname.startsWith('/api/')) return;

  // Media (SharePoint-mapped /uploads/* via the rewrite) — never cache, can be large.
  if (url.pathname.startsWith('/uploads/')) return;

  // Hashed build assets: the URL itself guarantees freshness, so serve
  // straight from cache when present and only hit the network on a miss.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(cacheFirst(event, request, STATIC_CACHE));
    return;
  }

  // Other Next.js internals (RSC payloads, HMR, image optimizer) must stay live.
  // A failed RSC fetch makes the router hard-navigate, which lands in the
  // navigation branch below and gets the cached shell.
  if (url.pathname.startsWith('/_next/')) return;
  if (url.searchParams.has('_rsc')) return;

  if (request.mode === 'navigate') {
    // This worker owns /m navigations only; everything else on the origin
    // (marketing pages, other app surfaces) passes straight through.
    if (!isMobilePath(url.pathname)) return;
    event.respondWith(
      networkFirst(event, request, SHELL_CACHE, url.pathname, NAV_TIMEOUT_MS, () => navigationFallback(url)),
    );
    return;
  }

  event.respondWith(cacheFirst(event, request, STATIC_CACHE));
});

// ── Background Sync: replay the offline queue when connectivity returns ──────
// Chrome Android fires this even after the tab is gone. The page-side
// `flushQueue` is the primary replayer; this is the safety net. Both may run —
// every write endpoint dedupes on its client id (or is an idempotent upsert),
// so a double send is harmless. Semantics mirror src/lib/offline/queue.ts:
// 2xx/409 → remove; permanent 4xx (not 408/429) → bounded retries then
// `failed`; anything else → keep; `failed` items skipped; network error stops.

const QUEUE_DB = 'fleetops-offline';
const QUEUE_STORE = 'queue';
const SESSION_DB = 'fleetops-query-cache';
const SESSION_STORE = 'kv';
const TOKEN_KEY = 'fleetops_mobile_token';
const SYNC_TAG = 'fleetops-flush';
const SYNC_MAX_RETRIES = 3;
const SYNC_TIMEOUT_MS = 45000;

function openDb(name) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });
}
function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function readToken() {
  const db = await openDb(SESSION_DB);
  if (!db.objectStoreNames.contains(SESSION_STORE)) return null;
  const v = await reqToPromise(db.transaction(SESSION_STORE, 'readonly').objectStore(SESSION_STORE).get(TOKEN_KEY));
  return typeof v === 'string' ? v : null;
}
async function listItems(db) {
  if (!db.objectStoreNames.contains(QUEUE_STORE)) return [];
  const items = await reqToPromise(db.transaction(QUEUE_STORE, 'readonly').objectStore(QUEUE_STORE).getAll());
  return items.sort((a, b) => a.createdAt - b.createdAt);
}
function putItem(db, item) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    tx.objectStore(QUEUE_STORE).put(item);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
function deleteItem(db, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    tx.objectStore(QUEUE_STORE).delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
function isPermanentRejection(status) {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}
function buildInit(item, token) {
  const headers = Object.assign({}, item.headers || {});
  if (token) headers.Authorization = 'Bearer ' + token;
  let body;
  const b = item.body;
  if (b == null) {
    body = undefined;
  } else if (typeof b === 'object' && b.blob instanceof Blob) {
    const form = new FormData();
    form.append(b.fieldName || 'file', b.blob, b.fileName || undefined);
    for (const k of Object.keys(b.fields || {})) form.append(k, b.fields[k]);
    body = form;
  } else if (b instanceof FormData || b instanceof Blob) {
    body = b;
  } else if (typeof b === 'string') {
    body = b;
    if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
  } else {
    body = JSON.stringify(b);
    if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
  }
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(SYNC_TIMEOUT_MS) : undefined;
  return { method: item.method, headers, body, signal };
}
async function replayQueue() {
  const token = await readToken().catch(() => null);
  if (!token) return; // logged out — the page-side flush handles re-login recovery
  const db = await openDb(QUEUE_DB);
  const items = await listItems(db);
  for (const item of items) {
    if (item.failed) continue;
    let res;
    try {
      res = await fetch(item.url, buildInit(item, token));
    } catch {
      break; // connection gone again — the next sync event retries
    }
    const now = Date.now();
    if (res.ok || res.status === 409) {
      await deleteItem(db, item.id).catch(() => undefined);
      // The page clears stable client-id scopes on drain (localStorage) — a worker cannot; the page's
      // next load reconciles via TTL / the 409 dedupe. Documented trade-off.
    } else if (isPermanentRejection(res.status)) {
      const retries = (item.retries || 0) + 1;
      const text = await res.text().catch(() => '');
      await putItem(db, Object.assign({}, item, {
        retries, failed: retries >= SYNC_MAX_RETRIES ? true : item.failed,
        attempts: (item.attempts || 0) + 1, lastStatus: res.status, lastError: text.slice(0, 200), lastAttemptAt: now,
      })).catch(() => undefined);
    } else {
      const text = await res.text().catch(() => '');
      await putItem(db, Object.assign({}, item, {
        attempts: (item.attempts || 0) + 1, lastStatus: res.status, lastError: text.slice(0, 200), lastAttemptAt: now,
      })).catch(() => undefined);
    }
  }
}
self.addEventListener('sync', (event) => {
  if (event.tag !== SYNC_TAG) return;
  event.waitUntil(replayQueue().catch((err) => console.error('[sw] background replay failed', err)));
});
