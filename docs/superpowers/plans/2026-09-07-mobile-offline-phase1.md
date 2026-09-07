# Mobile Offline Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `/m` usable without connectivity: cached reads survive a cold start, every form submit either lands or queues (including on a "connected but dead" link), the app shell and JS load offline, and queued photos are not evicted.

**Architecture:** Build on the existing Module G foundation (`public/sw.js`, `src/lib/offline/queue.ts`, `useOfflineQueue`) — do not rewrite it. Four independent slices: (1) persist the React Query cache to IndexedDB via `PersistQueryClientProvider` so lists and job cards render from the last sync; (2) one `submitOrQueue()` helper with a fetch timeout that treats network errors and timeouts as "offline" and replaces the four hand-rolled `navigator.onLine` branches; (3) service worker precaches the core `/m` routes and keeps a network-first-with-cache-fallback copy of `/_next/static` chunks; (4) request persistent storage so Android does not evict the IndexedDB queue.

**Tech Stack:** Next.js 16 App Router, React 19, TanStack Query 5.101 (+ `@tanstack/react-query-persist-client`, `@tanstack/query-async-storage-persister` pinned to 5.101.0), IndexedDB, Service Worker, Vitest 4 (+ `fake-indexeddb` for IDB tests, jsdom for browser APIs).

**Background you need:**
- `/m/*` is the mobile PWA. `src/app/m/layout.tsx` wraps everything in `QueryProvider` → `MobileAuthProvider`. `src/app/m/(app)/layout.tsx` is the authenticated shell (mounts `ServiceWorkerRegister`, `OfflineBanner`).
- Auth = 30-day JWT in localStorage (`src/lib/mobile/client.ts`). All mobile reads/writes go through `mobileRequest()` / `mobileApi.*` which unwrap `{ success, data, error }` envelopes and throw `MobileApiError` on non-2xx.
- The offline queue (`src/lib/offline/queue.ts`) stores `QueuedItem { id, url, method, body, kind, createdAt }` in IndexedDB DB `fleetops-offline` and replays on reconnect. Server endpoints dedupe on `clientReportId` / `clientClaimId`, so replaying twice is safe. `id` of the queue item must be that client id.
- Today only `navigator.onLine === false` triggers the queue. A phone with 1-bar LTE reports `onLine: true`, the fetch throws `TypeError` or hangs, and the user sees "Failed to submit". Photos (`src/lib/mobile/photoUpload.ts`) already catch `TypeError`; the JSON submits do not.
- Real bug to be aware of: `useBreakdownReport` uses `useMutation` with TanStack's default `networkMode: 'online'`. When `navigator.onLine` is false the mutation is *paused* and its `mutationFn` never runs, so the existing offline branch inside it is unreachable. Setting `mutations.networkMode: 'offlineFirst'` (Task 3) fixes this.
- Project rules: `npm run lint`, `npx tsc --noEmit`, `npm test` must be green. Never hardcode hex colours (use tokens). No silent error swallowing — fire-and-forget must `console.error`. Conventional commits, one concern per commit.
- Vitest: tests live next to source as `*.test.ts`. Default env is node; put `/** @vitest-environment jsdom */` as the first line when a test needs `window`/`navigator`/`DOMException`.
- Dev server runs under PM2 (`pm2 restart fleetops-web-4010`). Do **not** run `npm run build` while the dev server runs — `pm2 stop fleetops-web-4010` first, build, then `pm2 restart fleetops-web-4010`.

**Out of scope (Phase 2):** `/m/sync` queue screen, Background Sync API, voucher-form local drafts, offline recovery creation, photo-upload timeouts (videos up to 100 MB — a timeout there needs its own design).

---

## File Structure

| Path | Responsibility |
|---|---|
| `src/lib/offline/idbStorage.ts` (create) | Tiny async key/value store on IndexedDB DB `fleetops-query-cache`. Shape matches TanStack's `AsyncStorage` (`getItem`/`setItem`/`removeItem`). Separate DB from the queue so neither needs a version bump. |
| `src/lib/offline/idbStorage.test.ts` (create) | Round-trip tests using `fake-indexeddb`. |
| `src/lib/offline/queryPersistence.ts` (create) | Pure config: `createMobileQueryClient()`, cache key/buster/maxAge constants, `clearPersistedQueries()`. |
| `src/lib/offline/queryPersistence.test.ts` (create) | Locks the invariants (`gcTime >= maxAge`, `networkMode: 'offlineFirst'` for queries *and* mutations, clear removes the key). |
| `src/components/providers/MobileQueryProvider.tsx` (create) | `PersistQueryClientProvider` wired to `idbStorage`. Replaces `QueryProvider` in `src/app/m/layout.tsx` only — the dashboard keeps its own provider untouched. |
| `src/app/m/layout.tsx` (modify) | Swap provider. |
| `src/lib/mobile/auth.tsx` (modify) | Clear in-memory + persisted query cache on logout and on new session (different user on same phone must not see the previous user's jobs). |
| `src/lib/offline/persistentStorage.ts` (create) | `requestPersistentStorage()` wrapper over `navigator.storage.persist()`. |
| `src/lib/offline/persistentStorage.test.ts` (create) | jsdom tests with a stubbed `navigator.storage`. |
| `src/app/m/(app)/layout.tsx` (modify) | Call `requestPersistentStorage()` once authenticated. |
| `src/lib/mobile/client.ts` (modify) | Add `timeoutMs` option (default 20 s for JSON requests, none for multipart) and export `isOfflineError()`. |
| `src/lib/mobile/client.test.ts` (create) | Tests for `isOfflineError` and the timeout default. |
| `src/lib/offline/submitOrQueue.ts` (create) | `submitOrQueue()` — the single decision point "send now or enqueue". |
| `src/lib/offline/submitOrQueue.test.ts` (create) | Offline / success / TypeError / TimeoutError / HTTP 409 paths. |
| `src/app/m/(app)/assignments/breakdown/[id]/useBreakdownReport.ts` (modify) | Use `submitOrQueue`. |
| `src/app/m/(app)/assignments/detailing/[id]/page.tsx` (modify) | Use `submitOrQueue` in `handleSave` and `handleSubmit`. |
| `src/app/m/(app)/claims/new/page.tsx` (modify) | Use `submitOrQueue`. |
| `public/sw.js` (modify) | Precache core `/m` routes; network-first + cache fallback for `/_next/static/**`; bounded static cache. |
| `package.json` (modify) | Add the two TanStack persist packages and `fake-indexeddb` (dev). |

---

### Task 1: Install dependencies

**Files:**
- Modify: `package.json`, `package-lock.json`

- [ ] **Step 1: Install runtime and dev packages, pinned to the installed TanStack version**

The installed `@tanstack/react-query` is 5.101.0 (`node_modules/@tanstack/react-query/package.json`). The persist packages carry an exact-version peer dependency, so pin them.

Run:
```bash
npm install @tanstack/react-query-persist-client@5.101.0 @tanstack/query-async-storage-persister@5.101.0
npm install -D fake-indexeddb@6.2.5
```
Expected: no `ERESOLVE` peer warnings for `@tanstack/*`. `package.json` gains the three entries.

- [ ] **Step 2: Confirm the existing suite still runs**

Run: `npm test`
Expected: all tests pass (same count as before).

- [ ] **Step 3: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore(mobile): add TanStack persist packages + fake-indexeddb for offline phase 1"
```

---

### Task 2: IndexedDB key/value storage for the query cache

**Files:**
- Create: `src/lib/offline/idbStorage.ts`
- Test: `src/lib/offline/idbStorage.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// src/lib/offline/idbStorage.test.ts
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { idbStorage } from './idbStorage';

describe('idbStorage', () => {
  it('returns null for a missing key', async () => {
    expect(await idbStorage.getItem('nope')).toBeNull();
  });

  it('round-trips a string value', async () => {
    await idbStorage.setItem('k', 'v1');
    expect(await idbStorage.getItem('k')).toBe('v1');
  });

  it('overwrites on repeated setItem', async () => {
    await idbStorage.setItem('k2', 'first');
    await idbStorage.setItem('k2', 'second');
    expect(await idbStorage.getItem('k2')).toBe('second');
  });

  it('removeItem deletes the key and is a no-op when absent', async () => {
    await idbStorage.setItem('k3', 'x');
    await idbStorage.removeItem('k3');
    expect(await idbStorage.getItem('k3')).toBeNull();
    await expect(idbStorage.removeItem('k3')).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/offline/idbStorage.test.ts`
Expected: FAIL — `Failed to resolve import "./idbStorage"`.

- [ ] **Step 3: Write the implementation**

```ts
// src/lib/offline/idbStorage.ts
/**
 * Minimal async key/value store on IndexedDB (Module G — offline phase 1).
 *
 * Backs the persisted React Query cache for the mobile PWA. Kept in its OWN
 * database (`fleetops-query-cache`) so it never has to share a schema version
 * with the offline write queue (`fleetops-offline` in ./queue.ts).
 *
 * Shape matches TanStack's `AsyncStorage` contract so it can be handed straight
 * to `createAsyncStoragePersister({ storage })`. No React dependency.
 */

const DB_NAME = 'fleetops-query-cache';
const DB_VERSION = 1;
const STORE = 'kv';

export interface AsyncKeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

let dbPromise: Promise<IDBDatabase> | null = null;

/** Opens (and lazily caches) the connection. Rejects when `indexedDB` is unavailable (SSR, locked-down browsers). */
function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open query cache DB'));
  });

  // Let a later call retry instead of caching the rejection forever.
  dbPromise.catch(() => {
    dbPromise = null;
  });

  return dbPromise;
}

function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function runWrite(fn: (store: IDBObjectStore) => void): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
      }),
  );
}

export const idbStorage: AsyncKeyValueStorage = {
  async getItem(key) {
    try {
      const db = await openDb();
      const value = await promisifyRequest(db.transaction(STORE, 'readonly').objectStore(STORE).get(key));
      return typeof value === 'string' ? value : null;
    } catch {
      // No IndexedDB (SSR / private mode) → behave like an empty cache.
      return null;
    }
  },

  async setItem(key, value) {
    try {
      await runWrite((store) => {
        store.put(value, key);
      });
    } catch (err) {
      console.error('[query cache] failed to persist', err);
    }
  },

  async removeItem(key) {
    try {
      await runWrite((store) => {
        store.delete(key);
      });
    } catch (err) {
      console.error('[query cache] failed to remove', err);
    }
  },
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/offline/idbStorage.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/offline/idbStorage.ts src/lib/offline/idbStorage.test.ts
git commit -m "feat(mobile): IndexedDB key/value storage for the persisted query cache"
```

---

### Task 3: Query client config + persisted `MobileQueryProvider`

**Files:**
- Create: `src/lib/offline/queryPersistence.ts`
- Test: `src/lib/offline/queryPersistence.test.ts`
- Create: `src/components/providers/MobileQueryProvider.tsx`
- Modify: `src/app/m/layout.tsx`

- [ ] **Step 1: Write the failing test**

```ts
// src/lib/offline/queryPersistence.test.ts
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { idbStorage } from './idbStorage';
import {
  QUERY_CACHE_KEY,
  QUERY_CACHE_MAX_AGE_MS,
  clearPersistedQueries,
  createMobileQueryClient,
} from './queryPersistence';

describe('createMobileQueryClient', () => {
  it('keeps cached queries at least as long as the persisted cache maxAge', () => {
    const client = createMobileQueryClient();
    const { gcTime } = client.getDefaultOptions().queries ?? {};
    expect(typeof gcTime).toBe('number');
    expect(gcTime as number).toBeGreaterThanOrEqual(QUERY_CACHE_MAX_AGE_MS);
  });

  it('runs queries AND mutations offline-first so cached data renders and mutationFns are not paused', () => {
    const client = createMobileQueryClient();
    expect(client.getDefaultOptions().queries?.networkMode).toBe('offlineFirst');
    expect(client.getDefaultOptions().mutations?.networkMode).toBe('offlineFirst');
  });
});

describe('clearPersistedQueries', () => {
  it('removes the persisted cache entry', async () => {
    await idbStorage.setItem(QUERY_CACHE_KEY, '{"stale":true}');
    await clearPersistedQueries();
    expect(await idbStorage.getItem(QUERY_CACHE_KEY)).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/offline/queryPersistence.test.ts`
Expected: FAIL — `Failed to resolve import "./queryPersistence"`.

- [ ] **Step 3: Write the config module**

```ts
// src/lib/offline/queryPersistence.ts
/**
 * React Query persistence config for the mobile PWA (Module G — offline phase 1).
 *
 * Pure values + a QueryClient factory; the React wiring lives in
 * `src/components/providers/MobileQueryProvider.tsx`.
 *
 * Why offlineFirst: with TanStack's default `networkMode: 'online'`, a query
 * with no cached data shows a spinner forever while the phone reports
 * offline, and a mutation is PAUSED — its mutationFn never runs, so the
 * form-level "enqueue when offline" branches are unreachable. `offlineFirst`
 * fires the function once (so our own fetch error handling decides what to
 * do) and only then pauses retries.
 */

import { QueryClient } from '@tanstack/react-query';
import { idbStorage } from './idbStorage';

/** Storage key under which the dehydrated cache is written. */
export const QUERY_CACHE_KEY = 'fleetops-mobile-rq';

/** Bump when the shape of cached API payloads changes incompatibly. */
export const QUERY_CACHE_BUSTER = 'v1';

/** How long a persisted cache is trusted before being discarded (24 h). */
export const QUERY_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function createMobileQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        // Must be >= QUERY_CACHE_MAX_AGE_MS, otherwise restored queries are
        // garbage-collected (default 5 min) before they can be shown.
        gcTime: QUERY_CACHE_MAX_AGE_MS,
        retry: 1,
        refetchOnWindowFocus: true,
        networkMode: 'offlineFirst',
      },
      mutations: {
        networkMode: 'offlineFirst',
      },
    },
  });
}

/** Drops the persisted cache — call on logout / new session. */
export function clearPersistedQueries(): Promise<void> {
  return idbStorage.removeItem(QUERY_CACHE_KEY);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/offline/queryPersistence.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Write the provider**

```tsx
// src/components/providers/MobileQueryProvider.tsx
'use client';

import { useState } from 'react';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { idbStorage } from '@/lib/offline/idbStorage';
import {
  QUERY_CACHE_BUSTER,
  QUERY_CACHE_KEY,
  QUERY_CACHE_MAX_AGE_MS,
  createMobileQueryClient,
} from '@/lib/offline/queryPersistence';

/**
 * React Query provider for `/m/*` with the cache persisted to IndexedDB.
 *
 * On a cold start (Android killed the tab, or the phone is offline) the
 * last successful responses — job lists, recovery pool, job cards, fleet
 * list — are restored before the first render's queries fire, so screens
 * render from the last sync instead of an empty state.
 *
 * Only successful queries are persisted (TanStack default). The dashboard
 * keeps using the plain `QueryProvider`; nothing here touches it.
 */
export default function MobileQueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(createMobileQueryClient);
  const [persister] = useState(() =>
    createAsyncStoragePersister({
      storage: idbStorage,
      key: QUERY_CACHE_KEY,
      // Coalesce the burst of cache updates after a refetch into one IDB write.
      throttleTime: 1000,
    }),
  );

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: QUERY_CACHE_MAX_AGE_MS,
        buster: QUERY_CACHE_BUSTER,
      }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}
```

- [ ] **Step 6: Swap the provider in the mobile root layout**

In `src/app/m/layout.tsx` change the import and both JSX tags:

```tsx
import MobileQueryProvider from '@/components/providers/MobileQueryProvider';
```
and
```tsx
    <MobileQueryProvider>
      <MobileAuthProvider>
        ...
      </MobileAuthProvider>
    </MobileQueryProvider>
```
(Remove the old `import QueryProvider from '@/components/providers/QueryProvider';` line.)

- [ ] **Step 7: Typecheck and lint**

Run: `npx tsc --noEmit && npm run lint`
Expected: clean.

- [ ] **Step 8: Smoke test in the browser**

With PM2 dev server running (`pm2 status` shows `fleetops-web-4010` online): open `http://localhost:4010/m`, log in, open Jobs. In DevTools → Application → IndexedDB you should see database `fleetops-query-cache` with store `kv` containing key `fleetops-mobile-rq`. Reload the page: the Jobs list paints immediately (from cache) and then refetches.

- [ ] **Step 9: Commit**

```bash
git add src/lib/offline/queryPersistence.ts src/lib/offline/queryPersistence.test.ts src/components/providers/MobileQueryProvider.tsx src/app/m/layout.tsx
git commit -m "feat(mobile): persist React Query cache to IndexedDB, offline-first network mode"
```

---

### Task 4: Clear the query cache on logout and on a new session

**Files:**
- Modify: `src/lib/mobile/auth.tsx`

Two people can share a phone. The persisted cache must not leak one user's jobs to the next login.

- [ ] **Step 1: Import the pieces**

At the top of `src/lib/mobile/auth.tsx` add:

```ts
import { useQueryClient } from '@tanstack/react-query';
import { clearPersistedQueries } from '@/lib/offline/queryPersistence';
```

- [ ] **Step 2: Grab the client inside the provider**

Inside `MobileAuthProvider`, directly after `const [loading, setLoading] = useState(true);` add:

```ts
  // MobileAuthProvider renders inside MobileQueryProvider (see src/app/m/layout.tsx).
  const queryClient = useQueryClient();
```

- [ ] **Step 3: Clear on new session and on logout**

Replace `applySession`:

```ts
  const applySession = useCallback(
    (session: LoginResponse) => {
      // A different user may be logging in on the same phone — drop whatever
      // the previous session cached (memory + IndexedDB) before storing the
      // new identity.
      queryClient.clear();
      void clearPersistedQueries();
      setMobileToken(session.token);
      persistUser(session.user);
      setUser(session.user);
    },
    [queryClient],
  );
```

Replace `logout`:

```ts
  const logout = useCallback(() => {
    clearMobileToken();
    try {
      window.localStorage.removeItem(USER_KEY);
    } catch {
      // ignore
    }
    queryClient.clear();
    void clearPersistedQueries();
    setUser(null);
  }, [queryClient]);
```

- [ ] **Step 4: Typecheck, lint, test**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: clean, all tests pass.

- [ ] **Step 5: Smoke test**

Log in on `/m`, open Jobs (cache populates), log out. In DevTools → Application → IndexedDB → `fleetops-query-cache` → `kv`: the `fleetops-mobile-rq` entry is gone (or re-written as an empty client shortly after — either is fine; what matters is no job data remains).

- [ ] **Step 6: Commit**

```bash
git add src/lib/mobile/auth.tsx
git commit -m "feat(mobile): clear persisted query cache on logout and new session"
```

---

### Task 5: Request persistent storage

**Files:**
- Create: `src/lib/offline/persistentStorage.ts`
- Test: `src/lib/offline/persistentStorage.test.ts`
- Modify: `src/app/m/(app)/layout.tsx`

Chrome on Android may evict IndexedDB under storage pressure ("best-effort" storage). Queued photos live there. `navigator.storage.persist()` asks for the "persistent" bucket; installed PWAs and frequently-used sites are granted it silently.

- [ ] **Step 1: Write the failing test**

```ts
/** @vitest-environment jsdom */
// src/lib/offline/persistentStorage.test.ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestPersistentStorage } from './persistentStorage';

function stubStorage(impl: Partial<StorageManager> | undefined) {
  Object.defineProperty(navigator, 'storage', { value: impl, configurable: true });
}

afterEach(() => {
  stubStorage(undefined);
  vi.restoreAllMocks();
});

describe('requestPersistentStorage', () => {
  it('returns false when the API is missing', async () => {
    stubStorage(undefined);
    expect(await requestPersistentStorage()).toBe(false);
  });

  it('does not re-request when already persisted', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    stubStorage({ persisted: vi.fn().mockResolvedValue(true), persist });
    expect(await requestPersistentStorage()).toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it('requests persistence and returns the browser decision', async () => {
    const persist = vi.fn().mockResolvedValue(false);
    stubStorage({ persisted: vi.fn().mockResolvedValue(false), persist });
    expect(await requestPersistentStorage()).toBe(false);
    expect(persist).toHaveBeenCalledOnce();
  });

  it('returns false and warns when the API throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubStorage({
      persisted: vi.fn().mockRejectedValue(new Error('boom')),
      persist: vi.fn(),
    });
    expect(await requestPersistentStorage()).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/offline/persistentStorage.test.ts`
Expected: FAIL — `Failed to resolve import "./persistentStorage"`.

- [ ] **Step 3: Write the implementation**

```ts
// src/lib/offline/persistentStorage.ts
/**
 * Ask the browser to treat this origin's storage as persistent (Module G).
 *
 * Without it, Chrome on Android may evict IndexedDB — including queued
 * offline submissions and their photo blobs — when the device runs low on
 * space. Installed PWAs / engaged sites are granted persistence silently;
 * otherwise the browser may decline, which is fine: the call is advisory.
 *
 * @returns true when storage is (now) persistent.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const storage = navigator.storage;
  if (!storage || typeof storage.persist !== 'function' || typeof storage.persisted !== 'function') {
    return false;
  }
  try {
    if (await storage.persisted()) return true;
    return await storage.persist();
  } catch (err) {
    console.warn('[offline] storage.persist() failed', err);
    return false;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/offline/persistentStorage.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Call it from the authenticated shell**

In `src/app/m/(app)/layout.tsx`:

Add the import:
```ts
import { requestPersistentStorage } from '@/lib/offline/persistentStorage';
```

Add a second effect directly below the existing redirect `useEffect`:
```ts
  // Ask for durable storage once the user is in — the offline queue (and its
  // photo blobs) must survive Android storage pressure.
  useEffect(() => {
    if (isAuthenticated) void requestPersistentStorage();
  }, [isAuthenticated]);
```

- [ ] **Step 6: Typecheck and lint**

Run: `npx tsc --noEmit && npm run lint`
Expected: clean.

- [ ] **Step 7: Commit**

```bash
git add src/lib/offline/persistentStorage.ts src/lib/offline/persistentStorage.test.ts "src/app/m/(app)/layout.tsx"
git commit -m "feat(mobile): request persistent storage so the offline queue survives eviction"
```

---

### Task 6: Fetch timeout + `isOfflineError()` in the mobile client

**Files:**
- Modify: `src/lib/mobile/client.ts`
- Test: `src/lib/mobile/client.test.ts`

Dead-link behaviour today: `fetch` hangs for a minute or more. Add a default 20 s timeout for JSON requests (not multipart — photo/video uploads can legitimately take longer), and one predicate that says "this failure means no usable network".

`AbortSignal.timeout()` rejects with a `DOMException` named `TimeoutError`. A caller-initiated abort (React Query cancelling a query) is `AbortError` — that is **not** offline and must not enqueue anything.

- [ ] **Step 1: Write the failing test**

```ts
/** @vitest-environment jsdom */
// src/lib/mobile/client.test.ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError, isOfflineError, mobileRequest } from './client';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('isOfflineError', () => {
  it('treats fetch network failures (TypeError) as offline', () => {
    expect(isOfflineError(new TypeError('Failed to fetch'))).toBe(true);
  });

  it('treats our request timeout (TimeoutError) as offline', () => {
    expect(isOfflineError(new DOMException('timed out', 'TimeoutError'))).toBe(true);
  });

  it('does NOT treat a caller abort or an HTTP error as offline', () => {
    expect(isOfflineError(new DOMException('aborted', 'AbortError'))).toBe(false);
    expect(isOfflineError(new MobileApiError('Conflict', 409))).toBe(false);
    expect(isOfflineError(new Error('other'))).toBe(false);
  });
});

describe('mobileRequest timeout', () => {
  it('attaches a timeout signal to JSON requests by default', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { ok: 1 } }), { status: 200 }),
    );
    await mobileRequest('/api/mobile/ping', { method: 'POST', body: { a: 1 } });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('does not add a timeout to multipart uploads unless asked', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: 'url' }), { status: 200 }),
    );
    await mobileRequest('/api/mobile/photos', { method: 'POST', formData: new FormData() });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeUndefined();
  });

  it('rejects with TimeoutError when the server never answers within timeoutMs', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
        }),
    );
    await expect(
      mobileRequest('/api/mobile/slow', { method: 'POST', body: {}, timeoutMs: 20 }),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/mobile/client.test.ts`
Expected: FAIL — `isOfflineError` is not exported; the `timeoutMs` option does not exist; `init.signal` is `undefined` for JSON requests.

- [ ] **Step 3: Implement in `src/lib/mobile/client.ts`**

Add after the `MobileApiError` class:

```ts
/** Default timeout for JSON requests. Multipart uploads get none unless asked. */
const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * True when a failure means "no usable network": the fetch itself failed
 * (`TypeError`) or our own timeout fired (`TimeoutError`). A caller-initiated
 * abort (`AbortError`, e.g. React Query cancelling) and HTTP errors are NOT
 * offline — the server was reached, or nobody was waiting.
 */
export function isOfflineError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  return typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'TimeoutError';
}

/** Combines the caller's signal with a timeout; falls back gracefully on old engines. */
function withTimeout(signal: AbortSignal | undefined, timeoutMs: number | undefined): AbortSignal | undefined {
  if (!timeoutMs || typeof AbortSignal === 'undefined' || typeof AbortSignal.timeout !== 'function') {
    return signal;
  }
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal;
}
```

Extend `RequestOptions`:

```ts
interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** FormData for multipart (photo) uploads — sent as-is, no JSON header. */
  formData?: FormData;
  signal?: AbortSignal;
  /**
   * Abort after this many ms with a `TimeoutError`. Defaults to
   * {@link DEFAULT_TIMEOUT_MS} for JSON requests; multipart uploads have no
   * default (videos can legitimately take minutes on cellular).
   */
  timeoutMs?: number;
}
```

In `mobileRequest`, change the destructure and the `fetch` call:

```ts
  const { method = 'GET', body, formData, signal, timeoutMs } = options;
  ...
  const effectiveTimeout = timeoutMs ?? (formData ? undefined : DEFAULT_TIMEOUT_MS);

  const res = await fetch(path, {
    method,
    headers,
    body: formData ?? (body !== undefined ? JSON.stringify(body) : undefined),
    signal: withTimeout(signal, effectiveTimeout),
  });
```

Update the doc comment on `mobileRequest` to mention: "Network failures surface as `TypeError`, timeouts as a `TimeoutError` DOMException — see `isOfflineError`."

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/mobile/client.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Typecheck, lint, full tests**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add src/lib/mobile/client.ts src/lib/mobile/client.test.ts
git commit -m "feat(mobile): default request timeout + isOfflineError predicate"
```

---

### Task 7: `submitOrQueue()` helper

**Files:**
- Create: `src/lib/offline/submitOrQueue.ts`
- Test: `src/lib/offline/submitOrQueue.test.ts`

One decision point for every JSON write from a mobile form: send now, or put it in the queue. Queues when the phone says offline, when fetch throws a network error, or when our timeout fires. HTTP errors (4xx/5xx, including the 409 "already submitted" lock) propagate unchanged so callers keep their existing error handling.

- [ ] **Step 1: Write the failing test**

```ts
/** @vitest-environment jsdom */
// src/lib/offline/submitOrQueue.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';

vi.mock('./queue', () => ({ enqueue: vi.fn().mockResolvedValue(undefined) }));

import { enqueue } from './queue';
import { submitOrQueue } from './submitOrQueue';

const enqueueMock = vi.mocked(enqueue);

function setOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { value, configurable: true });
}

const input = {
  id: 'client-123',
  url: '/api/mobile/things',
  body: { hello: 'world' },
  kind: 'thing',
};

beforeEach(() => {
  enqueueMock.mockClear();
  setOnline(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('submitOrQueue', () => {
  it('queues without touching the network when the browser reports offline', async () => {
    setOnline(false);
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const outcome = await submitOrQueue(input);
    expect(outcome).toEqual({ status: 'queued' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'client-123', url: '/api/mobile/things', method: 'POST', kind: 'thing', body: input.body }),
    );
  });

  it('returns the unwrapped envelope data on success', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 201 }),
    );
    const outcome = await submitOrQueue<{ id: string }>(input);
    expect(outcome).toEqual({ status: 'sent', data: { id: 'srv-1' } });
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('queues when fetch throws a network error while "online"', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const outcome = await submitOrQueue(input);
    expect(outcome).toEqual({ status: 'queued' });
    expect(enqueueMock).toHaveBeenCalledOnce();
  });

  it('queues when the request times out', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    const outcome = await submitOrQueue(input);
    expect(outcome).toEqual({ status: 'queued' });
    expect(enqueueMock).toHaveBeenCalledOnce();
  });

  it('rethrows HTTP errors (e.g. 409 lock) without queueing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: 'Already submitted' }), { status: 409 }),
    );
    await expect(submitOrQueue(input)).rejects.toMatchObject({ status: 409 });
    expect(enqueueMock).not.toHaveBeenCalled();
    // Sanity: the rejection is our typed error, not a generic one.
    await expect(submitOrQueue(input)).rejects.toBeInstanceOf(MobileApiError);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/offline/submitOrQueue.test.ts`
Expected: FAIL — `Failed to resolve import "./submitOrQueue"`.

- [ ] **Step 3: Write the implementation**

```ts
// src/lib/offline/submitOrQueue.ts
/**
 * Send a mobile form write now, or park it in the offline queue (Module G).
 *
 * The one place that decides "network or queue" for JSON submits, so every
 * form behaves the same on a dead link:
 *
 *  - `navigator.onLine === false`      → queue, no network attempt
 *  - fetch throws (`TypeError`)        → queue   ("connected" but no data)
 *  - our timeout fires (`TimeoutError`) → queue   (link is up but useless)
 *  - HTTP 2xx                          → `{ status: 'sent', data }`
 *  - any other HTTP status             → throws `MobileApiError` unchanged,
 *                                         so 409 "already submitted" locks and
 *                                         422 validation errors still surface.
 *
 * The queue item's `id` MUST be the payload's client id (`clientReportId`,
 * `clientClaimId`, …) — the server dedupes on it, so a replay after a
 * response that got lost on the way back is harmless (409 → dropped).
 *
 * Photos are not sent through here; see `src/lib/mobile/photoUpload.ts`.
 */

import { isOfflineError, mobileRequest } from '@/lib/mobile/client';
import { enqueue } from './queue';

export interface SubmitOrQueueInput {
  /** Stable client-generated id. Becomes the queue item id; server dedupes on it. */
  id: string;
  /** Endpoint, e.g. `/api/mobile/customer-claims`. */
  url: string;
  /** Defaults to `POST`. */
  method?: 'POST' | 'PUT' | 'PATCH';
  /** JSON-serialisable payload. */
  body: unknown;
  /** Logical kind shown by the queue UI, e.g. `breakdown-report`. */
  kind: string;
  /** Override the default request timeout (ms). */
  timeoutMs?: number;
}

export type SubmitOutcome<T> = { status: 'sent'; data: T } | { status: 'queued' };

/** True when the browser reports no connection. (It can also be wrong the other way — hence the error handling below.) */
export function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export async function submitOrQueue<T = unknown>(input: SubmitOrQueueInput): Promise<SubmitOutcome<T>> {
  const { id, url, method = 'POST', body, kind, timeoutMs } = input;

  const queueIt = async (): Promise<SubmitOutcome<T>> => {
    await enqueue({ id, url, method, kind, body, createdAt: Date.now() });
    return { status: 'queued' };
  };

  if (isBrowserOffline()) return queueIt();

  try {
    const data = await mobileRequest<T>(url, { method, body, timeoutMs });
    return { status: 'sent', data };
  } catch (err) {
    if (isOfflineError(err)) return queueIt();
    throw err;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/offline/submitOrQueue.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/offline/submitOrQueue.ts src/lib/offline/submitOrQueue.test.ts
git commit -m "feat(mobile): submitOrQueue helper — queue on offline, network error, or timeout"
```

---

### Task 8: Breakdown report uses `submitOrQueue`

**Files:**
- Modify: `src/app/m/(app)/assignments/breakdown/[id]/useBreakdownReport.ts`

- [ ] **Step 1: Update imports**

Replace
```ts
import { mobileApi, MobileApiError, getMobileToken } from '@/lib/mobile/client';
import { enqueue } from '@/lib/offline/queue';
```
with
```ts
import { MobileApiError, getMobileToken } from '@/lib/mobile/client';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
```

- [ ] **Step 2: Replace the body of `mutationFn`**

Replace everything from the line `// Offline: queue the report (clientReportId dedupes server-side) and the` down to (and including) the line `return report;` with:

```ts
      // One decision point: send now, or queue when the phone is offline, the
      // fetch fails, or our timeout fires. `clientReportId` is the queue id,
      // so a replay can never double-post.
      const outcome = await submitOrQueue<ReportResponse>({
        id: clientReportId,
        url: reportUrl,
        body: reportPayload,
        kind: 'breakdown-report',
      });

      const token = getMobileToken();
      const plate = state.vehicleNumber.trim().toUpperCase();

      if (outcome.status === 'queued') {
        // No server report id exists yet, so photos go up tagged with the
        // shared clientReportId: the photo endpoint stores them unattached and
        // the report-create reconcile links them once the queued POST lands.
        if (photos.length > 0) {
          await uploadOrQueuePhotos(photos, token ?? '', {
            clientReportId,
            ...(plate ? { vehicleNumber: plate } : {}),
          });
        }
        // Synthetic success so onSuccess navigates away.
        return {
          id: clientReportId,
          assignmentId,
          status: 'QUEUED_OFFLINE',
          createdAt: new Date().toISOString(),
        } satisfies ReportResponse;
      }

      const report = outcome.data;

      // Upload photos against the returned report id. Offline-tolerant: a
      // mid-flight drop queues the photo instead of losing it.
      if (photos.length > 0 && token) {
        await uploadBreakdownPhotos(photos, report.id, token, plate ? { vehicleNumber: plate } : undefined);
      }
      return report;
```

The lines above it (`const rich = …`, `const reportUrl = …`, `const reportPayload = {…}`) stay as they are.

- [ ] **Step 3: Typecheck and lint**

Run: `npx tsc --noEmit && npm run lint`
Expected: clean (in particular no "unused import" for `mobileApi`/`enqueue`).

- [ ] **Step 4: Manual check — dead-link submit queues instead of erroring**

In Chrome DevTools → Network, set throttling to **Offline** (this makes `navigator.onLine` false) *or*, to exercise the "connected but dead" path, add a request-blocking pattern `*/api/mobile/assignments/*/report` (Network → Block request URL). Open a breakdown job on `/m/assignments`, fill the form, submit. Expected: the form navigates back to Jobs and the top banner shows `Offline — 1 queued …` or `Syncing 1 queued item…`; no red "Failed to submit" error. Remove the block / throttling: the banner flashes `Synced`.

- [ ] **Step 5: Commit**

```bash
git add "src/app/m/(app)/assignments/breakdown/[id]/useBreakdownReport.ts"
git commit -m "refactor(mobile): breakdown report submits via submitOrQueue"
```

---

### Task 9: Detailing form (save + submit) uses `submitOrQueue`

**Files:**
- Modify: `src/app/m/(app)/assignments/detailing/[id]/page.tsx`

`mobileApi` stays imported — the page uses it for check-in, delivered, return, reopen, photo delete, etc. Only the `enqueue` import goes.

- [ ] **Step 1: Update imports**

Replace
```ts
import { enqueue } from '@/lib/offline/queue';
```
with
```ts
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
```

- [ ] **Step 2: `handleSave` — replace the offline branch + POST**

Find, inside `handleSave`, the block that starts with `      const saveUrl = \`/api/mobile/assignments/${assignmentId}/save\`;` and ends with `      await mobileApi.post(saveUrl, savePayload);` (it contains the `if (typeof navigator !== 'undefined' && !navigator.onLine) { await enqueue({ id: \`${clientReportId}:save\`, … kind: 'detailing-save' … }) … }` branch). Replace that whole block with:

```ts
      // Send now, or queue when offline / the link is dead. Photos are already
      // queued by uploadDetailingPhotos, so a queued save just needs the
      // "Saved offline" confirmation instead of an error.
      const saveOutcome = await submitOrQueue({
        id: `${clientReportId}:save`,
        url: `/api/mobile/assignments/${assignmentId}/save`,
        body: savePayload,
        kind: 'detailing-save',
      });
      if (saveOutcome.status === 'queued') {
        if (photos.length > 0) setPhotos([]);
        setOfflineFlash(true);
        setTimeout(() => setOfflineFlash(false), 4000);
        return;
      }
```

The code that follows (`if (photoUrls.length > 0) { setSavedPhotoUrls(...` …) is unchanged.

- [ ] **Step 3: `handleSubmit` — replace the offline branch + POST**

Find, inside `handleSubmit`, the block that starts with the comment `      // Offline: queue the report (clientReportId dedupes server-side; photos` and ends with the closing of the POST:

```ts
      const res = await mobileApi.post<{
        id: string;
        jobCompleted?: boolean;
        scopeCompleted?: boolean;
      }>('/api/mobile/detailing-reports', reportPayload);
```

Replace that whole block with:

```ts
      // Send now, or queue when offline / the link is dead (clientReportId
      // dedupes server-side; photos were already queued by
      // uploadDetailingPhotos). A queued submit navigates away as if it
      // succeeded — it syncs on reconnect.
      const outcome = await submitOrQueue<{
        id: string;
        jobCompleted?: boolean;
        scopeCompleted?: boolean;
      }>({
        id: clientReportId,
        url: '/api/mobile/detailing-reports',
        body: reportPayload,
        kind: 'detailing-report',
      });
      if (outcome.status === 'queued') {
        router.replace(homePath);
        return;
      }
      const res = outcome.data;
```

Everything after (`if (res?.jobCompleted === false) { …`) is unchanged.

- [ ] **Step 4: Typecheck and lint**

Run: `npx tsc --noEmit && npm run lint`
Expected: clean. If lint reports `enqueue` still referenced, search the file for `enqueue(` — there must be none left.

- [ ] **Step 5: Run the detailing unit tests**

Run: `npx vitest run "src/app/m/(app)/assignments/detailing"`
Expected: PASS (these test the pure `_lib` helpers; they must be unaffected).

- [ ] **Step 6: Manual check**

Open a detailing job on `/m/assignments`. With DevTools Network → Block request URL `*/api/mobile/assignments/*/save`, tap **Save**. Expected: the "Saved offline" flash appears, no error. Unblock: banner flashes `Synced`. Repeat with `*/api/mobile/detailing-reports` blocked and **Submit**: you land back on Jobs with a queued item in the banner.

- [ ] **Step 7: Commit**

```bash
git add "src/app/m/(app)/assignments/detailing/[id]/page.tsx"
git commit -m "refactor(mobile): detailing save/submit go through submitOrQueue"
```

---

### Task 10: Customer claim uses `submitOrQueue`

**Files:**
- Modify: `src/app/m/(app)/claims/new/page.tsx`

- [ ] **Step 1: Update imports**

Replace
```ts
import { mobileApi, MobileApiError, getMobileToken, genId } from '@/lib/mobile/client';
import { enqueue } from '@/lib/offline/queue';
```
with
```ts
import { MobileApiError, getMobileToken, genId } from '@/lib/mobile/client';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
```

- [ ] **Step 2: Replace the offline branch + POST in `handleSubmit`**

Find the block starting at the comment `      // Offline: queue the claim (clientClaimId dedupes server-side; photos` and ending with:

```ts
      void queryClient.invalidateQueries({ queryKey: ['mobile-claims'] });
      router.replace('/m/claims');
```

Replace the whole block with:

```ts
      // Send now, or queue when offline / the link is dead (clientClaimId
      // dedupes server-side; photos already queued by uploadOrQueuePhotos).
      const outcome = await submitOrQueue<{ id: string; claimRef: string }>({
        id: clientClaimId,
        url: '/api/mobile/customer-claims',
        body: claimPayload,
        kind: 'customer-claim',
      });

      if (outcome.status === 'queued') {
        setOfflineFlash(true);
        setTimeout(() => {
          void queryClient.invalidateQueries({ queryKey: ['mobile-claims'] });
          router.replace('/m/claims');
        }, 1200);
        return;
      }

      void queryClient.invalidateQueries({ queryKey: ['mobile-claims'] });
      router.replace('/m/claims');
```

- [ ] **Step 3: Typecheck, lint, tests**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: clean.

- [ ] **Step 4: Manual check**

`/m/claims` → New Claim. Block `*/api/mobile/customer-claims` in DevTools, submit. Expected: "Saved offline" flash, back to My Claims, banner shows 1 queued. Unblock → `Synced`, claim appears in the list after refetch.

- [ ] **Step 5: Commit**

```bash
git add "src/app/m/(app)/claims/new/page.tsx"
git commit -m "refactor(mobile): customer claim submits via submitOrQueue"
```

---

### Task 11: Service worker — precache core routes, cache JS chunks with network-first

**Files:**
- Modify: `public/sw.js`

Current behaviour: only `/m` is precached, and `/_next/static/**` is fetched network-only with **no cache fallback**. Offline cold start therefore depends on the browser's HTTP cache having kept every chunk. Change: keep chunks in a bounded service-worker cache (network-first so dev/HMR and fresh deploys are never served stale; cache only used when the network fails), and precache the routes staff actually open so the offline fallback chain lands on a real screen instead of the `/m` redirector.

There is no unit test for the worker (browser-only script). Verification is the Playwright offline check in Task 12.

- [ ] **Step 1: Replace `public/sw.js` with the following**

```js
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
```

- [ ] **Step 2: Lint the worker for syntax**

Run: `node --check public/sw.js`
Expected: no output (exit 0).

- [ ] **Step 3: Confirm the worker updates in the browser**

Reload `/m/assignments` twice (the register component reloads once when a new worker activates). DevTools → Application → Service Workers shows the new worker activated; Application → Cache Storage lists `fleetops-shell-v4` (containing the precached routes) and `fleetops-static-v1`; `fleetops-shell-v3` is gone.

- [ ] **Step 4: Commit**

```bash
git add public/sw.js
git commit -m "feat(mobile): SW precaches core /m routes and keeps a cached fallback for JS chunks"
```

---

### Task 12: End-to-end offline verification (Playwright script)

**Files:**
- Create (scratch, not committed): `<scratchpad>/offline-check.mjs`

Proves the four slices together: log in, warm the cache, go fully offline, cold-reload, and assert the Jobs list still renders and a claim submit queues. Needs a mobile-capable user: set `MOBILE_EMAIL` / `MOBILE_PASSWORD` in the environment (any dashboard account with mobile field-ops access on the dev DB).

- [ ] **Step 1: Write the script**

```js
// offline-check.mjs — run with: node offline-check.mjs
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://localhost:4010';
const email = process.env.MOBILE_EMAIL;
const password = process.env.MOBILE_PASSWORD;
if (!email || !password) throw new Error('Set MOBILE_EMAIL and MOBILE_PASSWORD');

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
const page = await context.newPage();

// 1. Log in and warm the caches (SW install + React Query persist).
await page.goto(`${BASE}/m/login`);
await page.getByLabel(/email/i).fill(email);
await page.getByLabel(/password/i).fill(password);
await page.getByRole('button', { name: /sign in|log in/i }).click();
await page.waitForURL(/\/m\/assignments/);
await page.waitForSelector('text=/Active/');
await page.waitForTimeout(3000); // let the SW activate + persister throttle flush

const swCount = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
console.log('service workers registered:', swCount);

// 2. Go fully offline and cold-reload.
await context.setOffline(true);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('text=/Offline/', { timeout: 10_000 });
const hasJobsChrome = await page.getByText(/Active/).first().isVisible();
console.log('offline cold start renders Jobs shell:', hasJobsChrome);

// 3. Navigate offline to Claims and queue a claim.
await page.goto(`${BASE}/m/claims/new`, { waitUntil: 'domcontentloaded' });
await page.getByRole('button', { name: /parking/i }).click();
await page.getByLabel(/amount/i).fill('12.50');
await page.getByRole('button', { name: /submit/i }).click();
await page.waitForSelector('text=/Saved offline|queued/i', { timeout: 10_000 });
console.log('offline claim submit queued: true');

// 4. Back online → queue drains.
await context.setOffline(false);
await page.goto(`${BASE}/m/claims`);
await page.waitForSelector('text=/Synced/', { timeout: 20_000 });
console.log('queue synced after reconnect: true');

await browser.close();
```

- [ ] **Step 2: Run it against the PM2 dev server**

Run (from the repo root, with the scratchpad path substituted):
```bash
MOBILE_EMAIL=... MOBILE_PASSWORD=... node "<scratchpad>/offline-check.mjs"
```
Expected output:
```
service workers registered: 1
offline cold start renders Jobs shell: true
offline claim submit queued: true
queue synced after reconnect: true
```
If step 2 times out on `text=/Offline/`, the SW did not serve the shell — check DevTools → Application → Cache Storage for `fleetops-shell-v4`. If the Jobs shell renders but the list is empty, the persister did not restore — check IndexedDB `fleetops-query-cache` has the `fleetops-mobile-rq` key.

- [ ] **Step 3: Delete the test claim it created**

The script creates one real PARKING claim for the test user on the dev DB. Remove it via the dashboard claims module (or leave it if the dev DB is disposable — say which you did in the final report).

---

### Task 13: Full verification gate + production build

- [ ] **Step 1: Run the CI quartet**

```bash
npm run lint && npx tsc --noEmit && npm test
```
Expected: all green.

- [ ] **Step 2: Production build (stop the dev server first — shared `.next` dir)**

```bash
pm2 stop fleetops-web-4010 && npm run build && pm2 restart fleetops-web-4010
```
Expected: `npm run build` completes with no errors; PM2 shows `fleetops-web-4010` online afterwards.

- [ ] **Step 3: Confirm the tree is clean and the history is scoped**

Run: `git status && git log --oneline -12`
Expected: clean tree; the commits from Tasks 1–11 in order, nothing unrelated bundled in.

---

## Self-review notes

- **Spec coverage:** (1) persisted read cache → Tasks 2–4; (2) `submitOrQueue` + timeout for all four JSON submits → Tasks 6–10; (3) SW chunk fallback + route precache → Task 11; (4) `storage.persist()` → Task 5. Verification → Tasks 12–13.
- **Type consistency:** `submitOrQueue<T>` returns `SubmitOutcome<T>` with `status: 'sent' | 'queued'`; every call site branches on `outcome.status === 'queued'`. `isOfflineError` lives in `src/lib/mobile/client.ts` and is imported from there in `submitOrQueue.ts`. `clearPersistedQueries` is exported from `queryPersistence.ts` and used in `auth.tsx`. `QUERY_CACHE_*` constants are defined once in `queryPersistence.ts`.
- **Known trade-offs to mention in the final report:** default 20 s JSON timeout also applies to React Query GETs (after `retry: 1` a dead-link read shows the cached data plus `isError`); the SW's `_rsc` passthrough means in-app navigation offline relies on Next's hard-nav fallback landing on a precached route.

## Execution deviations (recorded during implementation, 2026-09-07)

- **Task 2:** `getItem` logs a `console.warn` on read failure (still returns `null`); added a no-IndexedDB degradation test. Reads are bounded by a 3 s timeout (`withReadTimeout`) and `openDb` handles `onblocked`, so the restore gate below can never hang the app.
- **Task 3:** `mutations.networkMode: 'offlineFirst'` default REMOVED — it would have dropped TanStack's paused-then-auto-resume behaviour for ~14 money-touching mutations that have no enqueue branch. `useBreakdownReport` sets `networkMode: 'offlineFirst'` locally instead (Task 8). Added `PERSISTED_QUERY_KEY_PREFIXES` allowlist + `mobileDehydrateOptions` (`shouldDehydrateMutation: () => false`); `mobile-vehicle-lookup` (customer PII) and `mobile-job-statement` (earnings) are never written to disk. `MobileQueryProvider` wraps children in `RestoreGate` (`useIsRestoring`) so lists do not flash their empty state during the IndexedDB restore, and passes `onError` to log a failed restore.
- **Task 8 (amended):** the `useMutation` call must include `networkMode: 'offlineFirst'` so its `mutationFn` runs while `navigator.onLine` is false.
- **Task 6:** fetch-thrown `TypeError`s are wrapped as `MobileNetworkError`; `isOfflineError` = `MobileNetworkError` or `TimeoutError` (a raw `TypeError`, e.g. circular JSON body, is a bug, not offline). Timeouts split: `DEFAULT_READ_TIMEOUT_MS` 20 s (GET) / `DEFAULT_WRITE_TIMEOUT_MS` 45 s (other JSON methods — above the 30 s SQL `requestTimeout` in `src/lib/db.ts`), none for multipart, `0` disables. Signals are composed manually (AbortController + setTimeout, cleared in `finally` spanning the body read) instead of `AbortSignal.timeout/any` (Safari < 17.4 lacked `any`). `flushQueue` replays now carry a 45 s per-item timeout so a dead link cannot stall the drain.
- **Task 7:** after a successful send `submitOrQueue` deletes any stale queued item with the same id (the detailing `/save` endpoint is an upsert with no dedupe — a timed-out-then-queued v1 must not replay over a newer v2). Queue failures are logged before rethrow. Residual (Phase 2): a `flushQueue` pass concurrent with an online send can still replay the twin; `useOfflineQueue` is mounted 3× so one reconnect triggers up to 3 flush passes; `queue.ts` has no unit tests; 401 on replay is retried forever.
- **Task 11:** worker gained a network deadline (4 s navigations / 3 s build assets) that serves the cached copy when one exists, an `response.ok` gate (404/5xx fall back to cache), `event.waitUntil` around cache writes, `/m`-scoped navigation handling (the SW controls the whole origin), `/uploads/**` never cached, a bounded + LRU-trimmed shell cache (40) with shells keyed by pathname, and re-precache on activate. Redeploy invariant: bump `SHELL_CACHE` to force-refresh precached markup on installed clients.
- **Tasks 8–10 (queued-while-online consequences):** `useOfflineQueue` now retries pending items every ≥30 s while online (no `online` event follows a dead-link queue) and shares one flush guard across its three mounts; `uploadOrQueuePhotos` has a 90 s timeout (timeout → queue) and queues immediately when no session token is present (previously an empty bearer reached the network and the photo was dropped); the detailing queued save performs the same photo/checklist bookkeeping as the sent path (only the flash differs). Known pre-existing gap kept for Phase 2: a photo rejected with an HTTP error (413/5xx) on either path is neither queued nor kept for retry.
- **Task 11 (second pass):** precached shells are protected from the LRU trim; `clients.claim()` runs before the activate re-precache (never gated on the network); `opaqueredirect` responses pass through the ok-gate; the activate re-precache comment now states plainly that a byte-identical `sw.js` redeploy runs neither install nor activate — bump `SHELL_CACHE`. `/uploads/**` media is deliberately never cached, so saved photos are not viewable offline. Deferred: `Cache-Control: immutable` guard for build assets (would disable the chunk fallback against the Turbopack dev server) — revisit for prod-vs-dev strategy.
- **Task 12 result (2026-09-07, production build on :4012):** SW registered; `fleetops-shell-v4` + `fleetops-static-v1` present; persisted query cache written; offline cold reload renders the Jobs shell from cache with no empty-state flash; offline navigation to precached `/m/recoveries` renders; offline claim submit queues (IndexedDB count 1); on reconnect the queued POST replays (200) and the queue drains. **Dev-server caveat:** under `next dev` (Turbopack) the offline reload serves every asset from the worker but React never hydrates (RestoreGate spinner stays; no errors) — a dev-runtime artefact, not reproducible on the production build. Verify offline behaviour against `npm run build && next start`, not the PM2 dev server.
- **Final whole-branch review follow-ups:** `flushQueue` treats 400/401/403/404/413/422 as permanent (bounded retries → `failed: true`) so the 30 s auto-retry cannot loop forever on a dead token; `AbortSignal.timeout` feature-detected in the replay; a failed `removeQueued` after a successful send is logged and skipped rather than aborting the pass; `flush()` never rejects; first `flushQueue` unit tests (`queue.flush.test.ts`); photos rejected with an HTTP error are logged when dropped; the service worker registers in production builds only (Turbopack dev chunks are mutable at stable URLs — the likely cause of the dev-only non-hydration). Phase 2 top item added: persist `clientReportId`/`clientClaimId` across reloads (a tab killed after an offline queue mints a new id on remount → potential double submit).
