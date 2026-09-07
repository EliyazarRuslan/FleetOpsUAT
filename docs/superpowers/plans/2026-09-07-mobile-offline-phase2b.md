# Mobile Offline Phase 2b Implementation Plan — reach, background sync, drafts

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend offline coverage to the screens and flows still online-only, sync queued work even when the app is closed, and surface photo refusals where the runner is looking.

**Architecture:** Builds on Phase 1 + 2a (`docs/superpowers/plans/2026-09-07-mobile-offline-phase1.md`, `…-phase2a.md`; branch `feat/mobile-offline-phase2`). Five independent slices: (1) the detailing form's prefill reads through the React Query cache (today it uses raw `mobileApi.get`, so the persisted cache never serves it offline) and the Jobs screen prefetches each active job's detail so forms open offline; (2) Background Sync: the service worker replays the IndexedDB queue on a `sync` event using a token mirrored into IndexedDB, so items send after the tab is killed; (3) voucher-form autosave goes through `submitOrQueue` (durable, last-write-wins) instead of a bare PATCH; (4) recovery job creation works offline against a cached fleet plate list, queued and validated server-side on replay; (5) a one-shot toast on the destination screen when photos were parked pre-failed.

**Tech Stack:** Next.js 16 App Router, React 19, TanStack Query 5.101 (persisted), IndexedDB, hand-rolled SW (`public/sw.js`, production-only registration), Vitest 4 + fake-indexeddb + jsdom.

**Background:**
- Everything from the Phase 1/2a "Background" sections applies (explicit-pathspec commits, tokens not hex, no silent swallowing, CI quartet; verify offline behaviour only on `npm run build && next start`; seeded user `driver1@goldbell.local`; Playwright scripts in the scratchpad).
- Queue: `src/lib/offline/queue.ts` — DB `fleetops-offline`, store `queue`, `QueuedItem { id, url, method, headers?, body, kind, scope?, createdAt, retries?, failed?, attempts?, lastStatus?, lastError?, lastAttemptAt? }`; `buildRequestInit(item, token)` (JSON / `FormData` / `Blob` / `{ blob, fieldName, fileName, fields }` photo envelope); `flushQueue(getToken)` semantics: 2xx/409 → remove (+ `clearStableClientId(item.scope)`); `isPermanentRejection(status)` (4xx except 408/429) → bounded retries (`MAX_RETRIES = 3`) then `failed: true`; other → keep; `failed` items skipped; in-memory backoff. `src/lib/offline/submitOrQueue.ts` — `submitOrQueue<T>({ id, url, method?: 'POST'|'PUT'|'PATCH', body, kind, scope?, timeoutMs? })`. `src/lib/offline/idbStorage.ts` — DB `fleetops-query-cache`, store `kv`, `idbStorage.getItem/setItem/removeItem` (strings). `src/lib/offline/queryPersistence.ts` — `PERSISTED_QUERY_KEY_PREFIXES` allowlist. `src/lib/offline/queueDescribe.ts` — labels per `kind`.
- Token: `src/lib/mobile/client.ts` `setMobileToken/getMobileToken/clearMobileToken` (localStorage). Callers: `src/lib/mobile/auth.tsx`, `src/app/m/sso/complete/page.tsx`, `src/app/m/sso/bridge/page.tsx`. A service worker cannot read localStorage.
- Detailing prefill: `src/app/m/(app)/assignments/detailing/[id]/page.tsx` `prefill()` (~line 219) awaits `mobileApi.get('/api/mobile/assignments')`, then `…?completed=1`, then `` `/api/mobile/recoveries/job/${assignmentId}` `` — none through React Query. Breakdown uses `useBreakdownCard` (React Query) and is fine.
- Voucher drafts: `src/app/m/(app)/voucher-forms/_components/useVoucherDraft.ts` debounces 800 ms then `PATCH /api/mobile/voucher-forms/:id { formData }` via `mobileRequest`; server (`src/app/api/mobile/voucher-forms/[id]/route.ts`) requires status `DRAFT`, else 409; `VehicleVoucherForm { id: number, voucherNo, voucherType, status, jobId, vehicleNumber, company, formData, signatures, pdfUrl, createdByName, createdAt }` (no `updatedAt`).
- Recovery creation: `src/app/m/(app)/recoveries/new/page.tsx` — `useFleetAutofill` queries `/api/mobile/vehicle-lookup?plate=` (`fc_fleet_listing`: `vehicle_no, model, customer_name, pic_contract, obu_number, fuel_type`) only when `online && plateQuery.length >= 4`; `canSubmitRecovery` (in `_components/submitHelpers.ts`) requires `online`; `useMutation` → `POST /api/mobile/recoveries` (zod `createSchema`; 404 `VEHICLE_NOT_FOUND` when the plate is not in the Prisma `Vehicle` master; 409 `DUPLICATE_JOB` when the plate already has an open job that day — this duplicate check IS the idempotency guard; there is no client id). `RecoveryCreatedPanel` shows the created reference. Types in `_components/types.ts` (`VehicleLookup`, `CreateRecoveryPayload`, …).
- Simple authenticated mobile GET route template: `src/app/api/mobile/tow-vendors/route.ts` (`getMobileUserFromRequest`, `getReadPool`, camelCase DTO, `{ success, data }`).
- Authenticated shell: `src/app/m/(app)/layout.tsx` renders `ChunkErrorRecovery`, `ServiceWorkerRegister`, `OfflineBanner`, children, `BottomNav`.
- react-doctor must stay 100/100 (`npx -y react-doctor@latest . --verbose`); avoid: prop callbacks invoked during render, chained `.filter().map()` where one loop works, `await` in loops (use `Promise.all` unless ordering matters — say so), oversized components (extract hooks/pure helpers).

**Out of scope (later):** queue body/metadata store split; Capacitor shell; periodic background sync; multi-device conflict resolution for voucher drafts.

---

## File Structure

| Path | Responsibility |
|---|---|
| `src/app/m/(app)/assignments/detailing/[id]/_lib/loadDetailingCard.ts` (create) + test | Pure-ish loader: resolves the card via `queryClient.fetchQuery` on the shared keys; returns `{ card, source }`. |
| `src/app/m/(app)/assignments/detailing/[id]/page.tsx` (modify) | `prefill()` uses the loader. |
| `src/lib/mobile/prefetchJobs.ts` (create) + test | Prefetch active jobs' detail queries into the cache. |
| `src/app/m/(app)/assignments/page.tsx` (modify) | Calls the prefetch after the active list loads (online only, throttled). |
| `src/lib/offline/queryPersistence.ts` (modify) | Allowlist `mobile-recovery-job`, `mobile-fleet-plates`. |
| `src/lib/mobile/sessionMirror.ts` (create) + test | Mirror the mobile token into IndexedDB (`fleetops-query-cache/kv`, key `fleetops_mobile_token`) for the worker. |
| `src/lib/mobile/client.ts` (modify) | `setMobileToken`/`clearMobileToken` also update the mirror. |
| `src/lib/offline/backgroundSync.ts` (create) + test | `requestBackgroundSync()` (feature-detected `registration.sync.register('fleetops-flush')`). |
| `src/lib/offline/queue.ts` (modify) | `enqueue` → `requestBackgroundSync()` after a successful put. |
| `public/sw.js` (modify) | `sync` handler: replay the queue with the mirrored token. |
| `src/app/m/(app)/voucher-forms/_components/useVoucherDraft.ts` (modify) + test | Autosave via `submitOrQueue` (`kind: 'voucher-draft'`, id `voucher:<id>:draft`), local mirror in `idbStorage` for reopen-before-sync. |
| `src/lib/offline/queueDescribe.ts` (modify) + test | Labels for `voucher-draft`, `recovery-create`. |
| `src/app/api/mobile/fleet-plates/route.ts` (create) + test | Full active plate list DTO for offline autofill. |
| `src/app/m/(app)/recoveries/new/_components/useFleetPlates.ts` (create) | Cached plate list + local lookup. |
| `src/app/m/(app)/recoveries/new/page.tsx`, `_components/submitHelpers.ts` (+test), `_components/RecoveryCreatedPanel.tsx` (modify) | Offline autofill fallback, `submitOrQueue` creation, "saved offline" panel state. |
| `src/lib/mobile/flash.ts` (create) + test, `src/components/mobile/FlashToast.tsx` (create), `src/app/m/(app)/layout.tsx` (modify) | One-shot cross-navigation toast; forms set it when photos were parked. |

---

### Task 1: Detailing prefill through the query cache + job prefetch

**Files:**
- Create: `src/app/m/(app)/assignments/detailing/[id]/_lib/loadDetailingCard.ts`, `…/loadDetailingCard.test.ts`
- Modify: `src/app/m/(app)/assignments/detailing/[id]/page.tsx` (the `prefill` callback only)
- Create: `src/lib/mobile/prefetchJobs.ts`, `src/lib/mobile/prefetchJobs.test.ts`
- Modify: `src/app/m/(app)/assignments/page.tsx`, `src/lib/offline/queryPersistence.ts`

Why: Phase 1 persisted the React Query cache, but the detailing form loads its card with raw `mobileApi.get` calls, so offline it shows "not found". Route those reads through `queryClient.fetchQuery` on the SAME keys the lists use (`['mobile-assignments']`, `['mobile-assignments', 'completed']`) plus a per-job key for the recovery-lane fallback, and prefetch that per-job query for each active job while online so it is in the persisted cache.

- [ ] **Step 1: Failing test for the loader**

```ts
/** @vitest-environment jsdom */
// src/app/m/(app)/assignments/detailing/[id]/_lib/loadDetailingCard.test.ts
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssignmentCard } from '@/lib/mobile/types';
import { loadDetailingCard, recoveryJobQueryKey } from './loadDetailingCard';

const detailing = (id: string) => ({ type: 'DETAILING', id, dispatchId: `d-${id}`, vehicleNumber: 'SKA1' }) as unknown as AssignmentCard;

afterEach(() => vi.restoreAllMocks());

describe('loadDetailingCard', () => {
  it('serves the card from the cached active list without a network call', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['mobile-assignments'], [detailing('j1')]);
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const result = await loadDetailingCard(qc, 'j1');
    expect(result.card?.id).toBe('j1');
    expect(result.source).toBe('active');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to the cached completed list', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['mobile-assignments'], []);
    qc.setQueryData(['mobile-assignments', 'completed'], [detailing('j2')]);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    const result = await loadDetailingCard(qc, 'j2');
    expect(result.card?.id).toBe('j2');
    expect(result.source).toBe('completed');
  });

  it('falls back to the cached recovery-lane job', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['mobile-assignments'], []);
    qc.setQueryData(['mobile-assignments', 'completed'], []);
    qc.setQueryData(recoveryJobQueryKey('j3'), detailing('j3'));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    const result = await loadDetailingCard(qc, 'j3');
    expect(result.card?.id).toBe('j3');
    expect(result.source).toBe('recovery');
  });

  it('returns null card when nothing is cached and the network is down', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: 0 } } });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    const result = await loadDetailingCard(qc, 'j4');
    expect(result.card).toBeNull();
    expect(result.source).toBe('none');
  });
});
```

- [ ] **Step 2: Run → FAIL** (`npx vitest run "src/app/m/(app)/assignments/detailing"`).

- [ ] **Step 3: Implement the loader**

```ts
// src/app/m/(app)/assignments/detailing/[id]/_lib/loadDetailingCard.ts
import type { QueryClient } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import type { AssignmentCard, DetailingCard } from '@/lib/mobile/types';

export const ACTIVE_KEY = ['mobile-assignments'] as const;
export const COMPLETED_KEY = ['mobile-assignments', 'completed'] as const;
export const recoveryJobQueryKey = (id: string) => ['mobile-recovery-job', id] as const;

/** 30 s — matches the list screens so a fresh cache entry is reused, not refetched. */
const STALE_MS = 30_000;

export type CardSource = 'active' | 'completed' | 'recovery' | 'none';

function pickDetailing(list: AssignmentCard[] | undefined, id: string): DetailingCard | undefined {
  return list?.find((a): a is DetailingCard => a.type === 'DETAILING' && a.id === id);
}

/** Resolves and caches a query; a failed fetch with cached data yields the cached data. */
async function cachedFetch<T>(qc: QueryClient, key: readonly unknown[], fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await qc.fetchQuery({ queryKey: key, queryFn: fn, staleTime: STALE_MS, retry: 0 });
  } catch {
    return qc.getQueryData<T>(key);
  }
}

/**
 * Resolve the DetailingCard behind the form THROUGH the React Query cache, so
 * the persisted cache serves it offline. Order: active list → completed list →
 * recovery-lane job endpoint (pool jobs are not on the caller's feed).
 */
export async function loadDetailingCard(
  qc: QueryClient,
  assignmentId: string,
): Promise<{ card: DetailingCard | null; source: CardSource }> {
  const active = await cachedFetch(qc, ACTIVE_KEY, () => mobileApi.get<AssignmentCard[]>('/api/mobile/assignments'));
  const fromActive = pickDetailing(active, assignmentId);
  if (fromActive) return { card: fromActive, source: 'active' };

  const completed = await cachedFetch(qc, COMPLETED_KEY, () => mobileApi.get<AssignmentCard[]>('/api/mobile/assignments?completed=1'));
  const fromCompleted = pickDetailing(completed, assignmentId);
  if (fromCompleted) return { card: fromCompleted, source: 'completed' };

  const job = await cachedFetch(qc, recoveryJobQueryKey(assignmentId), () =>
    mobileApi.get<DetailingCard>(`/api/mobile/recoveries/job/${encodeURIComponent(assignmentId)}`),
  );
  return job ? { card: job, source: 'recovery' } : { card: null, source: 'none' };
}
```

- [ ] **Step 4: Run → PASS.**

- [ ] **Step 5: Use it in the page.** In `page.tsx`'s `prefill` callback replace the three sequential `mobileApi.get` lookups with `const { card } = await loadDetailingCard(queryClient, assignmentId);` (`const queryClient = useQueryClient();` at the top of the component — `useQuery` is already imported from `@tanstack/react-query`; add `useQueryClient`). Keep all subsequent logic that consumes `card` unchanged (the not-found branch, `setForm`, draft hydration…). Remove now-unused imports.

- [ ] **Step 6: Prefetch — failing test**

```ts
/** @vitest-environment jsdom */
// src/lib/mobile/prefetchJobs.test.ts
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssignmentCard } from '@/lib/mobile/types';
import { prefetchActiveJobDetails } from './prefetchJobs';

afterEach(() => vi.restoreAllMocks());

const cards = [
  { type: 'DETAILING', id: 'a', dispatchId: 'd1' },
  { type: 'BREAKDOWN', id: 'b' },
  { type: 'DETAILING', id: 'c', dispatchId: 'd2' },
] as unknown as AssignmentCard[];

describe('prefetchActiveJobDetails', () => {
  it('prefetches the recovery-lane job query for each detailing card, once', async () => {
    const qc = new QueryClient();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((input) =>
      Promise.resolve(new Response(JSON.stringify({ success: true, data: { id: String(input).split('/').pop() } }), { status: 200 })),
    );
    await prefetchActiveJobDetails(qc, cards);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(qc.getQueryData(['mobile-recovery-job', 'a'])).toBeTruthy();
    await prefetchActiveJobDetails(qc, cards); // fresh → no refetch
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never throws when the network is down', async () => {
    const qc = new QueryClient();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await expect(prefetchActiveJobDetails(qc, cards)).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 7: Implement**

```ts
// src/lib/mobile/prefetchJobs.ts
import type { QueryClient } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import type { AssignmentCard, DetailingCard } from '@/lib/mobile/types';

/** Reuse while fresh — the detailing loader uses the same staleness. */
const STALE_MS = 30_000;

/**
 * Warm the persisted cache with each active detailing job's detail record so
 * the form opens offline even for recovery-lane jobs that only the
 * `/recoveries/job/:id` endpoint knows. Best-effort: failures are logged,
 * never thrown. Runs the prefetches in parallel — they are independent GETs.
 */
export async function prefetchActiveJobDetails(qc: QueryClient, cards: AssignmentCard[]): Promise<void> {
  const ids = cards.flatMap((c) => (c.type === 'DETAILING' ? [c.id] : []));
  await Promise.all(
    ids.map((id) =>
      qc
        .prefetchQuery({
          queryKey: ['mobile-recovery-job', id],
          queryFn: () => mobileApi.get<DetailingCard>(`/api/mobile/recoveries/job/${encodeURIComponent(id)}`),
          staleTime: STALE_MS,
          retry: 0,
        })
        .catch((err: unknown) => console.warn('[prefetch] job detail failed', id, err)),
    ),
  );
}
```
(`prefetchQuery` swallows errors already; the `.catch` is belt-and-braces and keeps the "never throws" contract explicit.)

- [ ] **Step 8: Call it from the Jobs screen.** In `src/app/m/(app)/assignments/page.tsx`, where the active list is available (find how `useAssignmentsList` / the active `assignments` array is obtained), add:
```ts
  const queryClient = useQueryClient();
  const { online } = useOfflineQueue();
  const prefetchedFor = useRef<string>('');
  useEffect(() => {
    if (!online || !assignments || tab !== 'active') return;
    const sig = assignments.map((a) => a.id).join(',');
    if (sig === prefetchedFor.current) return;
    prefetchedFor.current = sig;
    void prefetchActiveJobDetails(queryClient, assignments);
  }, [online, assignments, tab, queryClient]);
```
(adapt variable names to the page; `tab` is the active/completed segment state there). Import `useOfflineQueue` from `@/lib/offline/useOfflineQueue`.

- [ ] **Step 9: Allowlist** `'mobile-recovery-job'` in `PERSISTED_QUERY_KEY_PREFIXES` (`src/lib/offline/queryPersistence.ts`) and add it to the allowlist test.

- [ ] **Step 10:** `npx vitest run src/lib "src/app/m/(app)/assignments/detailing" && npx tsc --noEmit && npm run lint`; `npx -y react-doctor@latest . --verbose` shows no new findings.

- [ ] **Step 11: Commit** (explicit pathspec): `feat(mobile): detailing form loads its card through the persisted query cache; Jobs prefetches job details for offline`.

---

### Task 2: Background Sync

**Files:**
- Create: `src/lib/mobile/sessionMirror.ts`, `src/lib/mobile/sessionMirror.test.ts`
- Modify: `src/lib/mobile/client.ts` (`setMobileToken`, `clearMobileToken`)
- Create: `src/lib/offline/backgroundSync.ts`, `src/lib/offline/backgroundSync.test.ts`
- Modify: `src/lib/offline/queue.ts` (`enqueue`)
- Modify: `public/sw.js`

Why: the queue only drains while a tab is open. Chrome on Android fires a `sync` event in the worker when connectivity returns even with the app closed. The worker cannot read localStorage, so the token is mirrored into IndexedDB (same DB/store the query cache uses). Both replayers may run; the server dedupes report/claim/photo writes, and the detailing save is an idempotent upsert, so a race is harmless.

- [ ] **Step 1: Token mirror — failing test**
```ts
// src/lib/mobile/sessionMirror.test.ts
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { idbStorage } from '@/lib/offline/idbStorage';
import { MIRRORED_TOKEN_KEY, clearMirroredToken, mirrorToken } from './sessionMirror';

describe('session mirror', () => {
  it('writes and clears the token in the shared kv store', async () => {
    await mirrorToken('tok-1');
    expect(await idbStorage.getItem(MIRRORED_TOKEN_KEY)).toBe('tok-1');
    await clearMirroredToken();
    expect(await idbStorage.getItem(MIRRORED_TOKEN_KEY)).toBeNull();
  });
});
```
Implement:
```ts
// src/lib/mobile/sessionMirror.ts
/**
 * Mirror of the mobile JWT for the service worker (Module G — phase 2b).
 * A worker cannot read localStorage; Background Sync replays need the bearer
 * token, so `setMobileToken`/`clearMobileToken` keep this IndexedDB copy in
 * step. Same DB/store as the persisted query cache (`fleetops-query-cache`/`kv`).
 */
import { idbStorage } from '@/lib/offline/idbStorage';

export const MIRRORED_TOKEN_KEY = 'fleetops_mobile_token';

export function mirrorToken(token: string): Promise<void> {
  return idbStorage.setItem(MIRRORED_TOKEN_KEY, token);
}

export function clearMirroredToken(): Promise<void> {
  return idbStorage.removeItem(MIRRORED_TOKEN_KEY);
}
```
In `client.ts`: `setMobileToken` → after the localStorage write `void mirrorToken(token);` and `clearMobileToken` → `void clearMirroredToken();` (both already log internally on failure). Note the query cache is wiped on logout in `auth.tsx` via `clearPersistedQueries()` which removes only its own key, so the token key is independent — but `clearMobileToken` runs on logout, so the mirror goes too.

- [ ] **Step 2: Sync registration — failing test**
```ts
/** @vitest-environment jsdom */
// src/lib/offline/backgroundSync.test.ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BACKGROUND_SYNC_TAG, requestBackgroundSync } from './backgroundSync';

afterEach(() => vi.restoreAllMocks());

describe('requestBackgroundSync', () => {
  it('registers the flush tag when the API exists', async () => {
    const register = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve({ sync: { register } }) },
    });
    expect(await requestBackgroundSync()).toBe(true);
    expect(register).toHaveBeenCalledWith(BACKGROUND_SYNC_TAG);
  });
  it('returns false without throwing when unsupported', async () => {
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: undefined });
    expect(await requestBackgroundSync()).toBe(false);
  });
  it('returns false and warns when registration rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve({ sync: { register: vi.fn().mockRejectedValue(new Error('denied')) } }) },
    });
    expect(await requestBackgroundSync()).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });
});
```
Implement:
```ts
// src/lib/offline/backgroundSync.ts
/** Ask the worker to replay the queue when connectivity returns, even if the tab is gone (Chrome Android). Advisory: unsupported → false. */
export const BACKGROUND_SYNC_TAG = 'fleetops-flush';

interface SyncManagerLike { register(tag: string): Promise<void> }

export async function requestBackgroundSync(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return false;
  try {
    const reg = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & { sync?: SyncManagerLike };
    if (!reg.sync) return false;
    await reg.sync.register(BACKGROUND_SYNC_TAG);
    return true;
  } catch (err) {
    console.warn('[offline] background sync registration failed', err);
    return false;
  }
}
```
In `queue.ts` `enqueue`: after the transaction completes, `void requestBackgroundSync();` (import from `./backgroundSync`; it never throws). Add a test in `queue.flush.test.ts` or a new small file mocking `./backgroundSync` to assert `enqueue` calls it.

- [ ] **Step 3: Worker `sync` handler — append to `public/sw.js`**

```js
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
```
Bump nothing else (no cache names change). `node --check public/sw.js && npx eslint public/sw.js`. Update the header comment with a "Background Sync" bullet. NOTE the documented trade-off: a worker-side drain cannot clear the stable client id in localStorage; the id's TTL and the endpoints' 409/dedupe bound the consequence — record this in the plan deviations.

- [ ] **Step 4:** `npx vitest run src/lib/mobile src/lib/offline && npx tsc --noEmit && npm run lint`; react-doctor unchanged.
- [ ] **Step 5: Commits** (explicit pathspecs): `feat(mobile): mirror the mobile token into IndexedDB for the service worker`; `feat(mobile): Background Sync — the worker replays the offline queue when connectivity returns`.

---

### Task 3: Voucher-form autosave through the queue

**Files:**
- Modify: `src/app/m/(app)/voucher-forms/_components/useVoucherDraft.ts`; create `useVoucherDraft.test.tsx`
- Modify: `src/lib/offline/queueDescribe.ts` + test

- [ ] **Step 1: Failing test** (jsdom, `renderHook`, mock `@/lib/offline/submitOrQueue` and `@/lib/offline/idbStorage`):
  - `handleChange` on a DRAFT voucher debounces 800 ms (fake timers) then calls `submitOrQueue` with `{ id: 'voucher:7:draft', url: '/api/mobile/voucher-forms/7', method: 'PATCH', body: { formData }, kind: 'voucher-draft' }` and mirrors the draft to `idbStorage` under `voucher-draft:7` as JSON `{ formData, savedAt }`.
  - `queued` outcome sets `savedFlash` true and a new `savedOffline` flag true (surface "Saved on phone — will sync").
  - `MobileApiError` 409 (no longer DRAFT) sets `saveError` and stops further autosaves.
  - On seed: when `idbStorage` holds a local draft for the id whose `savedAt` is newer than `form.createdAt` AND the queue still has an item `voucher:7:draft` (mock `listQueued`), local `formData` wins over the server copy.
- [ ] **Step 2: Implement**: replace the `mobileRequest` PATCH with `submitOrQueue` (import); keep debounce; after a `sent` outcome remove the local mirror; expose `savedOffline: boolean`; update the JSDoc. `queueDescribe`: `'voucher-draft': 'Voucher draft'` with target `voucher <id>` from the url segment (`/voucher-forms/(\d+)`).
- [ ] **Step 3:** Show `savedOffline` in the editor footer where `savedFlash` is shown (`VoucherEditorFooter.tsx` — find the "Saved" indicator and add the offline wording).
- [ ] **Step 4:** tests, tsc, lint, react-doctor; commit `feat(mobile): voucher-form autosave is durable — queued offline, last write wins`.

---

### Task 4: Offline recovery job creation

**Files:**
- Create: `src/app/api/mobile/fleet-plates/route.ts`, `route.test.ts`
- Create: `src/app/m/(app)/recoveries/new/_components/useFleetPlates.ts`
- Modify: `src/app/m/(app)/recoveries/new/page.tsx`, `_components/submitHelpers.ts` (+ existing test), `_components/RecoveryCreatedPanel.tsx`, `src/lib/offline/queryPersistence.ts`, `src/lib/offline/queueDescribe.ts` (+ test)

- [ ] **Step 1: Endpoint** modelled on `tow-vendors/route.ts`: `GET /api/mobile/fleet-plates` → `SELECT vehicle_no, model, customer_name, pic_contract, obu_number, fuel_type FROM fc_fleet_listing WHERE vehicle_no IS NOT NULL` (read pool), mapped with the same `clean()`/IDLE rules as `vehicle-lookup/route.ts` into `VehicleLookup[]` (reuse/extract that mapping into `src/server/mobile/fleetLookupDto.ts` so both routes share it). Cap at `TOP 5000`. Route test: 401 without token; happy path maps a row. Note the payload size in the report.
- [ ] **Step 2: `useFleetPlates()`**: `useQuery({ queryKey: ['mobile-fleet-plates'], queryFn, staleTime: 6 h, gcTime: 24 h })`, returns `{ plates, lookup(plate) }` where `lookup` is a `useMemo`'d `Map<string, VehicleLookup>` keyed by upper-cased plate. Allowlist `'mobile-fleet-plates'` in `PERSISTED_QUERY_KEY_PREFIXES`.
- [ ] **Step 3: `useFleetAutofill`**: when `online` is false (or the lookup query errors), resolve `fleet` from `useFleetPlates().lookup(plateQuery)` instead of the network query (`enabled` stays online-only). Keep the untouched-field rules.
- [ ] **Step 4: Submit offline**: `canSubmitRecovery` drops the `online` requirement (update its test); the mutation's `mutationFn` becomes `submitOrQueue<CreateRecoveryResponse>({ id: clientRecoveryId, url: '/api/mobile/recoveries', body: payload, kind: 'recovery-create' })` where `clientRecoveryId = useStableClientId(\`recovery:new\`, CLAIM_CLIENT_ID_TTL_MS)` cleared after any outcome (like claims); `networkMode: 'offlineFirst'` on that mutation. On `queued`: `setCreated({ queued: true, vehicleNumber })` and `RecoveryCreatedPanel` renders a "Saved on this phone — the job is created when you are back online. Track it under Sync." state (add an optional `queued?: boolean` prop; keep the existing online state). Plate validation offline: if the plate is not in the cached list, show the existing plate error ("Vehicle not found in fleet master") client-side and block submit. Server replay semantics: 404 → permanent → Sync shows it; 409 `DUPLICATE_JOB` → removed as success (documented).
- [ ] **Step 5:** `queueDescribe`: `'recovery-create': 'New recovery job'` with target `vehicleNumber · scope` from the body.
- [ ] **Step 6:** tests (`submitHelpers.test.ts`, route test, describe test), tsc, lint, react-doctor; commit `feat(mobile): recovery jobs can be created offline against the cached fleet list`.

---

### Task 5: One-shot toast on the destination screen

**Files:**
- Create: `src/lib/mobile/flash.ts` (+ test), `src/components/mobile/FlashToast.tsx`
- Modify: `src/app/m/(app)/layout.tsx`, `useBreakdownReport.ts`, detailing page `handleSubmit`, claims page

- [ ] **Step 1:** `flash.ts`: `setFlash(message: string, tone: 'info'|'warning')` writes `sessionStorage['fleetops_flash']` (JSON with `at`); `takeFlash(): { message, tone } | null` reads-and-removes, ignoring entries older than 60 s. Tests (jsdom with a sessionStorage stub if needed).
- [ ] **Step 2:** `FlashToast.tsx` (`'use client'`): on mount and on `usePathname()` change, `takeFlash()`; render a dismissible bar under the header area (`role="status"`, tokens only, auto-hide 6 s, "View" link to `/m/sync` when tone is warning). Mount it in `(app)/layout.tsx` after `OfflineBanner`.
- [ ] **Step 3:** In the three navigating forms, when `rejected.length > 0`, call `setFlash(rejectedPhotoMessage(rejected), 'warning')` right before navigating (replace the `console.warn`-only handling; keep the warn).
- [ ] **Step 4:** tsc, lint, react-doctor; commit `feat(mobile): one-shot toast tells the runner when photos were parked for Sync`.

---

### Task 6: Verification

- [ ] `npm run lint && npx tsc --noEmit && npm test` (4 known `runtimeRoots` failures only); `npx -y react-doctor@latest . --verbose` → **100/100**.
- [ ] Production build + Playwright (extend the scratchpad script): open a detailing job online, go offline, cold reload the job form → prefilled from cache; recovery creation offline → queued, Sync lists "New recovery job", replays on reconnect (409 or 201 acceptable); voucher draft edit offline → Sync lists "Voucher draft". Background Sync cannot be driven by Playwright — verify the `sync` listener registers (`navigator.serviceWorker.ready` + `reg.sync` present) and manually via DevTools → Application → Service Workers → "Sync" tag on a real Chrome if available; record what was and was not verified.
- [ ] Clean up test records in the dev DB or list them.

## Execution deviations (recorded during implementation, 2026-09-07)

- **Process incident:** a read-only reviewer ran `git stash push -u` / `pop` on the shared working tree mid-task; the pop failed and split Task 4's uncommitted work across two stash entries and reverted this plan file. Files were restored from both stashes by the coordinator; the rule "reviewers never run mutating git commands" is now explicit in every review prompt.
- **react-doctor baseline (before 2b):** the branch scored 91/100 with `react-doctor@latest`. Fixed to 100/100: `OfflineBanner` split into `offline-banner/{bannerState,useSyncedFlash,useBannerActions,bars}`; `TrafficLiveMap` split into `useTrafficFeeds`, `liveMapData`, `mapIcons`, `bandStyles`, `LayerToggles`, `MapLayers` (parity-reviewed; `leaflet.heat` import moved next to `L.heatLayer`); `clearAllStableClientIds` single loop; bulk retries `Promise.allSettled` + per-item logging; `auth.test.tsx` uses `renderHook`.
- **Task 1:** `'mobile-recovery-job'` was missing from the persistence allowlist — added. Review: `fetchQuery` with `retry: 0` on the SHARED list keys flipped them to `error` offline (Jobs list showed an error and the persister dropped the key) → loader reads `getQueryData` only when offline, passes `signal`, surfaces the failure reason so 401 still bounces to login; prefetch retargeted to recovery-lane cards (`timeSlot === 'BREAKDOWN'`) and to the Recoveries pool's `sourceJobId`s (`/api/mobile/recoveries/job/:id` 404s for ordinary detailing jobs); `prefetchQuery` never rejects so logging moved to `fetchQuery().catch`.
- **Task 2 (review, plan premise corrected):** "a page+worker double send is harmless" was FALSE for `/api/mobile/photos` (no server dedupe). Fixes: persisted per-item `claimedUntil` stamp taken in one transaction by whichever replayer sends, conditional write-backs; `enqueue(item, { requestSync })` so bookkeeping / pre-failed photos do not register syncs; worker opens IndexedDB with the page's version and aborts any upgrade (a version-less open could create an empty DB and brick the page's stores); 8 items per `sync` event, 30 s each, re-register when incomplete, reject so Chrome retries; drained scopes recorded in kv and swept on session restore; token mirror backfilled for existing sessions; `getRegistration()` instead of `ready`; replay extracted to `public/sw-replay.js` with node tests. Carry-forward: server-side photo dedupe on a client photo id.
- **Task 3:** the "Saved ✓" indicator lives in `VoucherEditorHeader.tsx`; both header and footer show the saved-on-phone state. Plan premise corrected: `VehicleVoucherForm` DOES have `updatedAt` — the freshness gate compares against it. Review fixes: the async mirror seed no longer clobbers keystrokes typed before it resolved (skips adoption once the user has edited; cancels the pending debounce); set-aside (`failed`) items do not count as "still queued"; a 409 on a voucher-draft replay is a CONFLICT (voucher left DRAFT elsewhere), not success — `submitOrQueue`/`QueuedItem` gained `conflictOn409` so the item is set aside with a readable reason instead of being dropped as sent; after a live 409 the editor invalidates the voucher query and goes read-only; "Saved on phone ✓" clears on the next keystroke. Recorded residual: a replayed draft is last-write-wins against any newer server edit (no `If-Match`) — multi-device conflict resolution stays out of scope.
- **Task 5:** `useFlashMessage` uses render-time state adjustment (the effect form trips `react-hooks/set-state-in-effect`); the breakdown hook threads the message via `ReportResponse.rejectedPhotoFlash` because its navigation happens in `onSuccess`.
- **Task 4:** row→`VehicleLookup` mapping extracted to `src/server/mobile/fleetLookupDto.ts` and shared by `/vehicle-lookup` and the new `/fleet-plates` route (TOP 5000; 1,654 active plates ≈ 346 KB JSON today). `recovery:new` client id is queue-local only — the endpoint has no client-id field; the server's plate+day duplicate check is the idempotency guard. Offline, a plate absent from the cached list blocks submit client-side (`plateBlocked`) with the server's "Vehicle not found in fleet master" wording, replacing the old blanket online requirement.
- **Review round 2 (all tasks):**
  - Task 1: residual — online-but-dead-link (`navigator.onLine` true, fetch rejects) can still flip the shared assignments key to `error` after the 30 s stale window because the loader peeks with `retry: 0` (list itself retries twice). Not a regression; follow-up ticket. Recoveries page now prefetches pool `sourceJobId`s (`prefetchRecoveryPoolJobDetails`).
  - Task 2: claim write-backs must verify claim IDENTITY (stamp match), not existence — discard-then-resubmit inside the TTL reused the same stable id and the orphaned write-back could delete the fresh item; discard now also clears the scope's stable id. Claim TTL = send timeout + 10 s grace (was equal, zero margin). Residual the claim cannot close: a client-side abort does not prove the server never processed the write — server-side photo dedupe stays the carry-forward.
  - Task 3: reseed key is `${id}:${updatedAt}:${status}` so a 409-invalidated refetch resyncs `formData` and clears `locked`; pending debounce is flushed on unmount/voucher swap (`flushPendingSave`, state-free) so an edit typed < 800 ms before leaving is not lost.
  - Task 4 (CRITICAL caught in review): persisting the full fleet lookup DTO would have put every customer's company + PIC name into plaintext IndexedDB for 24 h on every phone. `/api/mobile/fleet-plates` now returns `FleetPlateSummary { vehicleNumber, vehicleModel }` only; `/vehicle-lookup` keeps the full DTO and stays unpersisted; offline autofill fills plate/model only. `FLEET_PLATES_CAP` with `{ plates, returned, truncated }` + warn at cap. Offline with a never-downloaded cache says "Fleet list not downloaded yet — open this screen once while online" instead of "not found".
  - Task 5: added `FlashToast` and `useBreakdownReport` tests; storage failures log once per page lifetime.
- **Review round 3:**
  - Task 3: a manually toggled `hasPendingEdit` flag was cleared by an OLDER save's `sent` resolution while a newer edit was still debounced; the cache write-back then reseeded the screen to the older value (server stayed correct, screen and any follow-up keystroke did not). Rule adopted: clear the pending-edit flag only when `pendingRef`/`saveTimer` are both empty.
  - Task 2: `submitOrQueue` overloads (literal `conflictOn409: true` → wider outcome type) broke `vi.mocked()` for consumers (mocks resolve against the last overload). Replaced with a flat `SubmitOutcome` union that includes `'conflict'`; callers narrow explicitly. `/m/sync` hides Retry for conflict items (it would 409 forever).
  - Task 2 (round 4): user "Retry now" stripped a LIVE claim and re-sent immediately — a concurrent duplicate send of the same record (duplicate photo). `retryQueued` now refuses while `claimedUntil` is in the future (UI shows "Sending…"); `releaseClaim` and the live-send cleanup are stamp-guarded like the other write-backs; the live-send claim TTL derives from the actual request timeout + `CLAIM_GRACE_MS`.
  - Task 3 (round 5): with latency above the 800 ms debounce two saves overlap; the newer save's start reset the shared refs the older save's guard reads, so the older `sent` still wrote its stale snapshot. A per-call generation counter (`saveGenerationRef`) now makes only the LATEST save's resolution write the cache / clear the pending flag.

## Verification (2026-09-07, production build of `3fe3565`)

- `npm run lint` clean; `npx tsc --noEmit` clean; `npm test` → 2434 passed, 4 failed (the known `runtimeRoots.test.ts` Windows-path cases only); `react-doctor` **100/100**.
- Playwright against `next start -p 4012` (scratchpad `offline-check-p2b.mjs`, seeded driver login): SyncManager present on the registration; token mirrored into IDB for the worker; `/api/mobile/fleet-plates` returns 1,654 plates with no PII keys and the persisted copy on disk (114 KB) has none; offline detailing form and recovery-job form render prefilled from cache; offline recovery form autofills model from the cached list, blocks an unknown plate with the message, queues the submit and shows the saved-on-phone panel; offline voucher editor renders, a keystroke mirrors to `voucher-draft:<id>` and queues `voucher-draft`; `/m/sync` renders offline listing both items; on reconnect the queue drains (recovery POST 201) and the recovery is visible via the API.
- Dev-DB artefacts from the run: one recovery job for plate GBC68R dated 2026-09-07 (second run hit the plate+day duplicate check) and DRAFT voucher form id 3 (`spare-key-undertaking`) owned by the seeded driver.
- Final commit after the build check: `f5fd846` (sync-row "Sending…" state refreshes when a claim clears or expires; `claimGraceConsistency` regex accepts `10_000`). Lint, tsc, react-doctor 100 and the offline/mobile/sync suites re-verified on it; UI-only change, not re-run through the Playwright script.
