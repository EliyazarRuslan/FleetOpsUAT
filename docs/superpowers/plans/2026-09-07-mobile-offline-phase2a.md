# Mobile Offline Phase 2a Implementation Plan — data safety + queue visibility

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the remaining ways an offline write can be duplicated or silently lost, and make the offline queue visible and actionable to field staff.

**Architecture:** Builds on Phase 1 (`docs/superpowers/plans/2026-09-07-mobile-offline-phase1.md`, branch `feat/mobile-offline-phase1`, now the base of `feat/mobile-offline-phase2`). Six independent slices: (1) client ids (`clientReportId` / `clientClaimId`) persist across tab kills so a remount cannot mint a second id for the same submission; (2) the queue records per-item attempt state (`attempts`, `lastStatus`, `lastError`, `lastAttemptAt`) and gains `retryQueued`/`discardQueued`; `useOfflineQueue` exposes the item list; (3) a `/m/sync` screen lists queued items with per-item retry/discard and a re-login prompt on 401; (4) photo uploads return a structured result so HTTP-rejected photos are kept in the form instead of vanishing; (5) job cards show a "Pending sync" pill when a queued write targets them; (6) the service worker serves `/_next/static` cache-first when the response is immutable (it now only registers in production, where chunks are content-hashed).

**Tech Stack:** Next.js 16 App Router, React 19, TanStack Query 5.101, IndexedDB, Vitest 4 + fake-indexeddb + jsdom, hand-rolled service worker.

**Background:**
- Everything in Phase 1's "Background you need" still applies (mobile JWT in localStorage, `mobileRequest`/`mobileApi`, `MobileApiError`, envelope shape, PM2 dev server, CI quartet, tokens not hex, no silent error swallowing, scoped conventional commits, `git commit -- <paths>` with explicit pathspecs because several implementers share one index).
- Queue module: `src/lib/offline/queue.ts` — `QueuedItem { id, url, method, headers?, body, kind, createdAt, retries?, failed? }`, `enqueue` (put by id), `listQueued`, `removeQueued`, `clearQueue`, `queueCount`, `flushQueue(getToken)` (bounded retries for `PERMANENT_REJECTION_STATUSES`, transient 5xx/429 kept, network error stops the pass), `markInFlight/clearInFlight/isInFlight`. Tests: `queue.flush.test.ts`, `queue.inflight.test.ts` (node env + `fake-indexeddb/auto`).
- Hook: `src/lib/offline/useOfflineQueue.ts` — `{ online, pending, flush, clear }`, module-level `flushing`/`lastFlushAt`, 5 s poll with ≥30 s auto-flush.
- Helper: `src/lib/offline/submitOrQueue.ts` — `submitOrQueue<T>({ id, url, method?, body, kind, timeoutMs? })` → `{status:'sent',data} | {status:'queued'}`; marks in-flight; removes stale twin after send.
- Photos: `src/lib/mobile/photoUpload.ts` — `uploadOrQueuePhotos(photos, token, fields?) → Promise<string[]>` (queues on offline / no token / `TypeError` / `TimeoutError`; logs and drops on `!res.ok`), `uploadBreakdownPhotos`, `PickedPhoto { file, previewUrl, kind, durationSec? }`. Callers: `useBreakdownReport.ts` (2), `detailing/[id]/_lib/uploadDetailingPhotos.ts` (wrapper used 6× in the detailing page incl. checklist + expenses), `claims/new/page.tsx`, `voucher-forms/_components/signatureUpload.ts`. Tests: `photoUpload.test.ts` (jsdom, mocks `@/lib/offline/queue`).
- Client ids are minted per mount: `useState(() => genId())` in `assignments/breakdown/[id]/page.tsx:61`, `assignments/detailing/[id]/page.tsx:85`, `claims/new/page.tsx:48`. The detailing save uses `${clientReportId}:save`.
- UI primitives: `MobileHeader { title, subtitle?, leading?, actions? }`, `MobileBackButton`, `SectionHeader`, `EmptyState { icon?, tone?, title, description?, action? }`, `StatusBadge { status?, tone?: 'success'|'warning'|'danger'|'info'|'neutral', size?, children }`, `Button { variant: 'primary'|'command'|'danger'|'warning'|'ghost'|'link', size, loading, disabled }`, `Spinner`, `cn`. Colours via CSS tokens only (`var(--color-…)`), never hex.
- `OfflineBanner` (`src/components/mobile/OfflineBanner.tsx`) is fixed to the top of the authenticated shell, shows amber while offline/queued with Retry/Clear, green "Synced" flash. `BottomNav` has `PRIMARY_ITEMS` and `OVERFLOW_ITEMS` (More sheet). `AssignmentCard` (`src/components/mobile/AssignmentCard.tsx`) renders a job; `AssignmentsBody.tsx` renders the lists.
- In this repo's jsdom, `window.localStorage` is undefined (jsdom 29); tests that need it install a small in-memory stub (see `src/lib/mobile/auth.test.tsx`).
- Verified in Phase 1: offline behaviour must be checked on `npm run build && next start` (worker registers in production only). Seeded dev user `driver1@goldbell.local` / `ChangeMe123!` via `POST /api/mobile/auth/login` (in-memory rate limit ≈10 logins; `pm2 restart fleetops-web-4010` resets it). A stored session lives in the scratchpad `session.json`; `offline-check.mjs` there is the Phase 1 verification script.

**Out of scope (Phase 2b):** Background Sync API, "download my jobs" prefetch, voucher-form local drafts, offline recovery creation, checklist/expense/signature photo callers moving to the structured result.

---

## File Structure

| Path | Responsibility |
|---|---|
| `src/lib/offline/clientId.ts` (create) + test | `getStableClientId(scope)` / `clearStableClientId(scope)` on localStorage; `useStableClientId(scope)` hook. |
| `src/app/m/(app)/assignments/breakdown/[id]/page.tsx`, `…/detailing/[id]/page.tsx`, `src/app/m/(app)/claims/new/page.tsx` (modify) | Use the stable id; clear it when appropriate. |
| `src/lib/offline/queue.ts` (modify) + `queue.flush.test.ts` (extend) | Attempt bookkeeping fields, `retryQueued`, `discardQueued`, `failedCount`. |
| `src/lib/offline/queueDescribe.ts` (create) + test | Pure: human label/target/status for a `QueuedItem`, `queuedAssignmentKeys(items)`. |
| `src/lib/offline/useOfflineQueue.ts` (modify) | Expose `items`, `failed`, `retryItem`, `discardItem`. |
| `src/app/m/(app)/sync/page.tsx` (create), `src/app/m/(app)/sync/_components/QueuedItemRow.tsx` (create) | The sync screen. |
| `src/components/mobile/OfflineBanner.tsx`, `src/components/mobile/BottomNav.tsx`, `public/sw.js` (modify) | Link to `/m/sync`; precache it. |
| `src/lib/mobile/photoUpload.ts` (modify) + test | `uploadOrQueuePhotosDetailed` → `{ urls, queued, rejected }`; `uploadOrQueuePhotos` keeps its `string[]` contract. |
| `useBreakdownReport.ts`, detailing page, claims page (modify) | Keep rejected photos in the form and surface a message. |
| `src/components/mobile/AssignmentCard.tsx`, `AssignmentsBody.tsx` (modify) | "Pending sync" pill. |
| `public/sw.js` (modify) | Cache-first for immutable `/_next/static`. |

---

### Task 1: Stable client ids across reloads

**Files:**
- Create: `src/lib/offline/clientId.ts`
- Test: `src/lib/offline/clientId.test.ts`
- Modify: `src/app/m/(app)/assignments/breakdown/[id]/page.tsx:61`, `src/app/m/(app)/assignments/detailing/[id]/page.tsx:85`, `src/app/m/(app)/claims/new/page.tsx:48`

Why: a submit that queues offline, followed by Android killing the tab, remounts the form with a fresh `genId()`. A second submit then enqueues a second item with a different dedupe key and the server creates two records. Persisting the id per scope in localStorage closes this.

Rules: job-scoped ids (`breakdown:<assignmentId>`, `detailing:<assignmentId>`) are kept until the submit is **sent** (a queued submit keeps the id so a retry from a fresh mount dedupes). The claim form's scope is `claim:new` and is cleared on **any** outcome (sent or queued — the queued item already carries the id) so the next new claim gets a fresh id.

- [ ] **Step 1: Write the failing test**

```ts
/** @vitest-environment jsdom */
// src/lib/offline/clientId.test.ts
import { beforeEach, describe, expect, it } from 'vitest';
import { clearStableClientId, getStableClientId, stableClientIdKey } from './clientId';

// jsdom 29 in this repo has no window.localStorage — install a tiny in-memory one.
function installStorage() {
  const store = new Map<string, string>();
  const stub: Storage = {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (k) => store.get(k) ?? null,
    key: (i) => Array.from(store.keys())[i] ?? null,
    removeItem: (k) => { store.delete(k); },
    setItem: (k, v) => { store.set(k, String(v)); },
  };
  Object.defineProperty(window, 'localStorage', { value: stub, configurable: true });
}

beforeEach(installStorage);

describe('getStableClientId', () => {
  it('returns the same id for the same scope across calls (survives a remount)', () => {
    const a = getStableClientId('breakdown:job-1');
    const b = getStableClientId('breakdown:job-1');
    expect(a).toBe(b);
    expect(a).toMatch(/[0-9a-f-]{20,}|^id-/);
  });

  it('returns different ids for different scopes', () => {
    expect(getStableClientId('breakdown:job-1')).not.toBe(getStableClientId('breakdown:job-2'));
  });

  it('clearStableClientId forces a new id next time', () => {
    const first = getStableClientId('claim:new');
    clearStableClientId('claim:new');
    expect(getStableClientId('claim:new')).not.toBe(first);
  });

  it('stores under a namespaced key', () => {
    getStableClientId('detailing:job-9');
    expect(window.localStorage.getItem(stableClientIdKey('detailing:job-9'))).toBeTruthy();
  });

  it('still returns an id when localStorage is unavailable', () => {
    Object.defineProperty(window, 'localStorage', { value: undefined, configurable: true });
    expect(getStableClientId('claim:new')).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

`npx vitest run src/lib/offline/clientId.test.ts` → FAIL (module missing).

- [ ] **Step 3: Implement**

```ts
// src/lib/offline/clientId.ts
'use client';

/**
 * Stable client ids for idempotent mobile submits (Module G — phase 2a).
 *
 * `clientReportId` / `clientClaimId` are the server's dedupe keys. Minting one
 * per React mount (`useState(() => genId())`) breaks the moment Android kills
 * the tab after an offline submit: the remount mints a NEW id, a second submit
 * enqueues a second item, and the server creates two records. Persisting the
 * id per logical scope in localStorage closes that hole.
 *
 * Scope conventions:
 *  - `breakdown:<assignmentId>` / `detailing:<assignmentId>` — kept until the
 *    submit is SENT (a queued submit keeps it so a later attempt dedupes).
 *  - `claim:new` — cleared on ANY outcome so the next claim gets a fresh id.
 */

import { useState } from 'react';
import { genId } from '@/lib/mobile/client';

const PREFIX = 'fleetops_client_id:';

export function stableClientIdKey(scope: string): string {
  return `${PREFIX}${scope}`;
}

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Returns the persisted id for `scope`, minting and storing one if absent. */
export function getStableClientId(scope: string): string {
  const store = storage();
  const key = stableClientIdKey(scope);
  try {
    const existing = store?.getItem(key);
    if (existing) return existing;
  } catch {
    // fall through — mint a fresh one
  }
  const fresh = genId();
  try {
    store?.setItem(key, fresh);
  } catch (err) {
    console.warn('[client id] could not persist id for', scope, err);
  }
  return fresh;
}

/** Forget the id for `scope` so the next `getStableClientId` mints a new one. */
export function clearStableClientId(scope: string): void {
  try {
    storage()?.removeItem(stableClientIdKey(scope));
  } catch (err) {
    console.warn('[client id] could not clear id for', scope, err);
  }
}

/** React convenience: stable for the component's lifetime AND across remounts. */
export function useStableClientId(scope: string): string {
  const [id] = useState(() => getStableClientId(scope));
  return id;
}
```

- [ ] **Step 4: Run to verify it passes** → 5 tests.

- [ ] **Step 5: Wire the three forms**

Breakdown page (`assignments/breakdown/[id]/page.tsx`): replace `const [clientReportId] = useState<string>(() => genId());` with `const clientReportId = useStableClientId(\`breakdown:${assignmentId}\`);` (import `useStableClientId` from `@/lib/offline/clientId`; the page already has `assignmentId` from `useParams` — check the variable name; remove `genId` from the client import if now unused). In `useBreakdownReport.ts` `onSuccess`, the mutation result tells sent vs queued: `status === 'QUEUED_OFFLINE'` is the synthetic queued response. Add `import { clearStableClientId } from '@/lib/offline/clientId';` and at the top of `onSuccess`: `if (data.status !== 'QUEUED_OFFLINE') clearStableClientId(\`breakdown:${assignmentId}\`);` (`onSuccess` receives `data` as its first argument — add the parameter).

Detailing page (`assignments/detailing/[id]/page.tsx`): replace `const [clientReportId] = useState<string>(() => genId());` with `const clientReportId = useStableClientId(\`detailing:${assignmentId}\`);`. In `handleSubmit`, on the **sent** path (right after `const res = outcome.data;`) add `clearStableClientId(\`detailing:${assignmentId}\`);`. Leave `handleSave` alone (saves are upserts; the id keeps saves idempotent).

Claims page (`claims/new/page.tsx`): replace `const [clientClaimId] = useState<string>(() => genId());` with `const clientClaimId = useStableClientId('claim:new');`. After `const outcome = await submitOrQueue…` and before branching, add `clearStableClientId('claim:new');` (both outcomes — the queued item carries the id).

- [ ] **Step 6:** `npx tsc --noEmit && npm run lint && npx vitest run src/lib/offline` → clean.

- [ ] **Step 7: Commit**

```bash
git add src/lib/offline/clientId.ts src/lib/offline/clientId.test.ts "src/app/m/(app)/assignments/breakdown/[id]/page.tsx" "src/app/m/(app)/assignments/breakdown/[id]/useBreakdownReport.ts" "src/app/m/(app)/assignments/detailing/[id]/page.tsx" "src/app/m/(app)/claims/new/page.tsx"
git commit -m "feat(mobile): client submit ids persist across reloads so a remount cannot double-submit" -- src/lib/offline/clientId.ts src/lib/offline/clientId.test.ts "src/app/m/(app)/assignments/breakdown/[id]/page.tsx" "src/app/m/(app)/assignments/breakdown/[id]/useBreakdownReport.ts" "src/app/m/(app)/assignments/detailing/[id]/page.tsx" "src/app/m/(app)/claims/new/page.tsx"
```

---

### Task 2: Queue attempt bookkeeping + retry/discard + item list in the hook

**Files:**
- Modify: `src/lib/offline/queue.ts`, `src/lib/offline/queue.flush.test.ts`
- Create: `src/lib/offline/queueDescribe.ts`, `src/lib/offline/queueDescribe.test.ts`
- Modify: `src/lib/offline/useOfflineQueue.ts`

- [ ] **Step 1: Extend `QueuedItem`** with optional fields (all documented):
```ts
  /** Total replay attempts so far (any outcome). */
  attempts?: number;
  /** HTTP status of the last attempt, or 0 for a network error / timeout. */
  lastStatus?: number;
  /** Short server error text or 'network' — for the sync screen. */
  lastError?: string;
  /** Epoch millis of the last attempt. */
  lastAttemptAt?: number;
```

- [ ] **Step 2: Failing tests in `queue.flush.test.ts`** (append to the existing file, same fixtures):
```ts
  it('records attempt bookkeeping on a transient 500', async () => {
    await enqueue(item('a'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('boom', { status: 500 }));
    await flushQueue(() => 'tok');
    const [a] = await listQueued();
    expect(a.attempts).toBe(1);
    expect(a.lastStatus).toBe(500);
    expect(a.lastError).toBe('boom');
    expect(a.lastAttemptAt).toBeGreaterThan(0);
  });

  it('records a network failure as status 0 / "network" on the item it stopped at', async () => {
    await enqueue(item('a'));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await flushQueue(() => 'tok');
    const [a] = await listQueued();
    expect(a.lastStatus).toBe(0);
    expect(a.lastError).toBe('network');
  });

  it('retryQueued clears the set-aside flag and retry count so the next pass sends it', async () => {
    await enqueue({ ...item('a'), failed: true, retries: 3, lastStatus: 401 });
    await retryQueued('a');
    const [a] = await listQueued();
    expect(a.failed).toBeUndefined();
    expect(a.retries).toBeUndefined();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(okResponse());
    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('discardQueued removes the item', async () => {
    await enqueue(item('a'));
    await discardQueued('a');
    expect(await listQueued()).toHaveLength(0);
  });

  it('failedCount counts only set-aside items', async () => {
    await enqueue({ ...item('a'), failed: true });
    await enqueue(item('b'));
    expect(await failedCount()).toBe(1);
  });
```
(`item(id)` / `okResponse()` are whatever fixtures the existing file already defines — reuse them; if named differently, adapt.) Run → FAIL.

- [ ] **Step 3: Implement in `queue.ts`**

Add exports:
```ts
/** Clears the set-aside state so the next flush pass replays the item. */
export async function retryQueued(id: string): Promise<void> {
  const db = await openDb();
  const existing = await promisifyRequest<QueuedItem | undefined>(
    db.transaction(STORE, 'readonly').objectStore(STORE).get(id),
  );
  if (!existing) return;
  const { failed: _failed, retries: _retries, ...rest } = existing;
  void _failed; void _retries;
  await enqueue(rest);
}

/** Drops one item without sending it (user chose to discard). */
export const discardQueued = removeQueued;

/** Number of items set aside after exhausting their retries. */
export async function failedCount(): Promise<number> {
  try {
    return (await listQueued()).filter((i) => i.failed).length;
  } catch {
    return 0;
  }
}
```
In `flushQueue`, add a small helper inside the module:
```ts
async function recordAttempt(item: QueuedItem, status: number, error: string): Promise<QueuedItem> {
  const updated: QueuedItem = {
    ...item,
    attempts: (item.attempts ?? 0) + 1,
    lastStatus: status,
    lastError: error.slice(0, 200),
    lastAttemptAt: Date.now(),
  };
  return updated;
}
```
and use it: on network error → `await enqueue(await recordAttempt(item, 0, 'network')).catch(() => undefined); break;`; on permanent rejection → build `next = await recordAttempt(item, response.status, detail)` (read `detail` via `response.text()` BEFORE deciding, once) then `enqueue({ ...next, retries, failed?: true })`; on transient 5xx/429 → `await enqueue(await recordAttempt(item, response.status, await response.text().catch(() => '')))`. Success path unchanged. Update the `flushQueue` JSDoc.

- [ ] **Step 4: `queueDescribe.ts` (pure) — failing test first**

```ts
// src/lib/offline/queueDescribe.test.ts
import { describe, expect, it } from 'vitest';
import type { QueuedItem } from './queue';
import { describeQueuedItem, queuedAssignmentKeys, queuedItemState } from './queueDescribe';

const base = { url: '/x', method: 'POST', createdAt: 1 } as const;

describe('describeQueuedItem', () => {
  it('labels a breakdown report with its plate and job', () => {
    const d = describeQueuedItem({ ...base, id: 'r1', kind: 'breakdown-report', body: { assignmentId: 'job-1', vehicleNumber: 'SKA1234A' } } as QueuedItem);
    expect(d.label).toBe('Breakdown report');
    expect(d.target).toContain('job-1');
  });
  it('labels a claim with category and amount', () => {
    const d = describeQueuedItem({ ...base, id: 'c1', kind: 'customer-claim', body: { category: 'PARKING', amount: 12.5 } } as QueuedItem);
    expect(d.label).toBe('Customer claim');
    expect(d.target).toBe('PARKING · $12.50');
  });
  it('labels a photo by file name', () => {
    const d = describeQueuedItem({ ...base, id: 'p1', kind: 'mobile-photo', body: { blob: new Blob(), fileName: 'p.jpg', fields: { vehicleNumber: 'SKA1' } } } as QueuedItem);
    expect(d.label).toBe('Photo');
    expect(d.target).toBe('p.jpg · SKA1');
  });
  it('falls back to the kind for unknown kinds', () => {
    expect(describeQueuedItem({ ...base, id: 'z', kind: 'something-new', body: {} } as QueuedItem).label).toBe('something-new');
  });
});

describe('queuedItemState', () => {
  it('is "failed" when set aside, "retrying" after attempts, else "waiting"', () => {
    expect(queuedItemState({ ...base, id: 'a', kind: 'k', body: {}, failed: true } as QueuedItem)).toBe('failed');
    expect(queuedItemState({ ...base, id: 'a', kind: 'k', body: {}, attempts: 2 } as QueuedItem)).toBe('retrying');
    expect(queuedItemState({ ...base, id: 'a', kind: 'k', body: {} } as QueuedItem)).toBe('waiting');
  });
});

describe('queuedAssignmentKeys', () => {
  it('collects assignment ids from breakdown bodies, save urls and detailing bodies', () => {
    const keys = queuedAssignmentKeys([
      { ...base, id: '1', kind: 'breakdown-report', body: { assignmentId: 'A' } },
      { ...base, id: '2', kind: 'detailing-save', url: '/api/mobile/assignments/B/save', body: {} },
      { ...base, id: '3', kind: 'detailing-report', body: { dispatchId: 'C', detailingJobId: 'D' } },
      { ...base, id: '4', kind: 'customer-claim', body: {} },
    ] as QueuedItem[]);
    expect([...keys].sort()).toEqual(['A', 'B', 'C', 'D']);
  });
});
```

Implementation:
```ts
// src/lib/offline/queueDescribe.ts
/** Pure helpers that turn a QueuedItem into something a runner can read (Module G — phase 2a). */
import type { QueuedItem } from './queue';

export interface QueuedItemDescription {
  label: string;
  /** Job / plate / amount — whatever identifies the item to the runner. */
  target: string;
}

const KIND_LABELS: Record<string, string> = {
  'breakdown-report': 'Breakdown report',
  'detailing-report': 'Detailing report',
  'detailing-save': 'Detailing save',
  'customer-claim': 'Customer claim',
  'mobile-photo': 'Photo',
};

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}

export function describeQueuedItem(item: QueuedItem): QueuedItemDescription {
  const body = (item.body ?? {}) as Record<string, unknown>;
  const label = KIND_LABELS[item.kind] ?? item.kind;
  switch (item.kind) {
    case 'breakdown-report':
      return { label, target: [str(body.vehicleNumber), str(body.assignmentId) && `job ${body.assignmentId}`].filter(Boolean).join(' · ') };
    case 'detailing-report':
    case 'detailing-save': {
      const fromUrl = /\/assignments\/([^/]+)\//.exec(item.url)?.[1];
      return { label, target: [str(body.vehicleNumber), fromUrl && `job ${fromUrl}`].filter(Boolean).join(' · ') };
    }
    case 'customer-claim': {
      const amount = typeof body.amount === 'number' ? `$${body.amount.toFixed(2)}` : null;
      return { label, target: [str(body.category), amount].filter(Boolean).join(' · ') };
    }
    case 'mobile-photo': {
      const fields = (body.fields ?? {}) as Record<string, unknown>;
      return { label, target: [str(body.fileName), str(fields.vehicleNumber)].filter(Boolean).join(' · ') };
    }
    default:
      return { label, target: '' };
  }
}

export type QueuedItemState = 'waiting' | 'retrying' | 'failed';

export function queuedItemState(item: QueuedItem): QueuedItemState {
  if (item.failed) return 'failed';
  if ((item.attempts ?? 0) > 0) return 'retrying';
  return 'waiting';
}

/** Every assignment-ish id a queued write targets — for the "Pending sync" pill on job cards. */
export function queuedAssignmentKeys(items: QueuedItem[]): Set<string> {
  const keys = new Set<string>();
  for (const item of items) {
    const body = (item.body ?? {}) as Record<string, unknown>;
    for (const k of ['assignmentId', 'dispatchId', 'detailingJobId']) {
      const v = str(body[k]);
      if (v) keys.add(v);
    }
    const fromUrl = /\/assignments\/([^/]+)\//.exec(item.url)?.[1];
    if (fromUrl) keys.add(decodeURIComponent(fromUrl));
  }
  return keys;
}
```

- [ ] **Step 5: `useOfflineQueue.ts`** — replace the `pending` count refresh with a list refresh and expose more:
```ts
export interface OfflineQueueState {
  online: boolean;
  pending: number;
  /** Items set aside after exhausting retries — need a human. */
  failed: number;
  /** Full queue, oldest first, for the sync screen and per-job markers. */
  items: QueuedItem[];
  flush: () => Promise<{ sent: number; failed: number }>;
  clear: () => Promise<void>;
  retryItem: (id: string) => Promise<void>;   // retryQueued + flush
  discardItem: (id: string) => Promise<void>; // discardQueued + refresh
}
```
`refreshCount` becomes `refresh()` = `listQueued()` (catch → `[]`), setting `items`, `pending = items.length`, `failed = items.filter(i => i.failed).length`, and returning the length (the timer uses it). Keep `POLL_MS`, the shared `flushing`, `lastFlushAt`, `AUTO_FLUSH_MIN_GAP_MS`. Import `retryQueued`, `discardQueued`. Update the JSDoc.

- [ ] **Step 6:** `npx vitest run src/lib/offline && npx tsc --noEmit && npm run lint` → clean. (Any caller destructuring `pending` keeps working.)

- [ ] **Step 7: Commit**

```bash
git add src/lib/offline/queue.ts src/lib/offline/queue.flush.test.ts src/lib/offline/queueDescribe.ts src/lib/offline/queueDescribe.test.ts src/lib/offline/useOfflineQueue.ts
git commit -m "feat(mobile): offline queue records attempt state, supports per-item retry/discard, exposes items" -- src/lib/offline/queue.ts src/lib/offline/queue.flush.test.ts src/lib/offline/queueDescribe.ts src/lib/offline/queueDescribe.test.ts src/lib/offline/useOfflineQueue.ts
```

---

### Task 3: `/m/sync` screen + links + precache

**Files:**
- Create: `src/app/m/(app)/sync/page.tsx`, `src/app/m/(app)/sync/_components/QueuedItemRow.tsx`
- Modify: `src/components/mobile/OfflineBanner.tsx`, `src/components/mobile/BottomNav.tsx`, `public/sw.js`

- [ ] **Step 1: Row component**

```tsx
// src/app/m/(app)/sync/_components/QueuedItemRow.tsx
'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import type { QueuedItem } from '@/lib/offline/queue';
import { describeQueuedItem, queuedItemState } from '@/lib/offline/queueDescribe';
import { fmtSgDate } from '@/lib/sgTime';

const STATE_LABEL = { waiting: 'Waiting', retrying: 'Retrying', failed: 'Needs attention' } as const;
const STATE_TONE = { waiting: 'info', retrying: 'warning', failed: 'danger' } as const;

interface Props {
  item: QueuedItem;
  online: boolean;
  onRetry: (id: string) => Promise<void>;
  onDiscard: (id: string) => Promise<void>;
}

/** One queued write: what it is, where it is going, what happened last time, and two actions. */
export default function QueuedItemRow({ item, online, onRetry, onDiscard }: Props) {
  const [busy, setBusy] = useState(false);
  const { label, target } = describeQueuedItem(item);
  const state = queuedItemState(item);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };

  return (
    <li className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--color-charcoal)]">{label}</p>
          {target && <p className="truncate text-xs text-neutral-600">{target}</p>}
          <p className="mt-1 text-2xs text-neutral-500">
            Queued {fmtSgDate(new Date(item.createdAt))}
            {item.attempts ? ` · ${item.attempts} ${item.attempts === 1 ? 'attempt' : 'attempts'}` : ''}
          </p>
        </div>
        <StatusBadge tone={STATE_TONE[state]} size="sm">{STATE_LABEL[state]}</StatusBadge>
      </div>

      {item.lastError && (
        <p className="mt-2 rounded-md bg-[var(--color-surface)] px-2 py-1 text-2xs text-neutral-700">
          {item.lastStatus ? `HTTP ${item.lastStatus}: ` : ''}{item.lastError}
        </p>
      )}

      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="command" disabled={busy || !online} loading={busy} onClick={() => void run(() => onRetry(item.id))}>
          Retry now
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Discard this ${label.toLowerCase()}? It will never be sent.`)) void run(() => onDiscard(item.id));
          }}
        >
          Discard
        </Button>
      </div>
    </li>
  );
}
```
(If `fmtSgDate` renders only the date, prefer a time-aware formatter from `src/lib/sgTime.ts` if one exists — e.g. `fmtSgTime`; check exports and pick the one that includes the clock time. Check `text-2xs` exists in the Tailwind config — `OfflineBanner` uses it, so it does.)

- [ ] **Step 2: Page**

```tsx
// src/app/m/(app)/sync/page.tsx
'use client';

import { useRouter } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import QueuedItemRow from './_components/QueuedItemRow';

/**
 * Sync — everything captured on this phone that has not reached the server.
 *
 * Lists the IndexedDB offline queue oldest-first with per-item Retry / Discard,
 * a bulk "Retry all", and a re-login prompt when the server has rejected an
 * item with 401 (the 30-day token expired while work was queued).
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function SyncPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();
  const { online, items, pending, failed, flush, retryItem, discardItem } = useOfflineQueue();

  const sessionExpired = items.some((i) => i.lastStatus === 401);

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="Sync"
        subtitle={online ? `${pending} waiting${failed ? ` · ${failed} need attention` : ''}` : 'Offline — will sync when back online'}
        leading={<MobileBackButton onClick={() => router.back()} label="Go back" />}
        actions={
          pending > 0 ? (
            <Button size="sm" variant="primary" disabled={!online} onClick={() => void flush()}>
              Retry all
            </Button>
          ) : undefined
        }
      />

      {sessionExpired && (
        <div className="mx-4 mt-3 rounded-lg border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg,transparent)] p-3 text-sm">
          <p className="font-semibold text-[var(--color-danger)]">Session expired</p>
          <p className="mt-0.5 text-neutral-700">Sign in again — queued items stay on this phone and send after you log in.</p>
          <Button size="sm" variant="danger" className="mt-2" onClick={() => { logout(); router.replace('/m/login'); }}>
            Sign in again
          </Button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-4">
        {items.length === 0 ? (
          <EmptyState tone="success" title="Everything is synced" description="Nothing is waiting on this phone." />
        ) : (
          <ul className="flex flex-col gap-3">
            {items.map((item) => (
              <QueuedItemRow key={item.id} item={item} online={online} onRetry={retryItem} onDiscard={discardItem} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
```
Check that `--status-danger-bg` exists in `src/app/globals.css` (Phase 1's banner used `--status-success-bg`); if there is no danger background token, use `bg-[var(--color-surface)]` instead — never a hex.

Important: `logout()` clears the mobile token but NOT the offline queue (the queue is per-device; items send after re-login with the new token). Confirm `logout` in `src/lib/mobile/auth.tsx` does not call `clearQueue` — it does not today.

- [ ] **Step 3: Banner links to the screen** — in `OfflineBanner.tsx`, wrap the label `<span>{label}</span>` in a `next/link` `<Link href="/m/sync" className="underline-offset-2 hover:underline">` when `pending > 0`; when `failed > 0` (new field) change the label to `${pending} queued · ${failed} need attention` and the amber tone stays. Keep Retry/Clear.

- [ ] **Step 4: Nav** — add to `OVERFLOW_ITEMS` in `BottomNav.tsx`: `{ href: '/m/sync', label: 'Sync', icon: <svg …arrows-in-a-circle path… /> }` using the same `ICON_CLS` and stroke style (an arrow-path icon: `M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15`).

- [ ] **Step 5: SW** — add `'/m/sync'` to `PRECACHE_ROUTES` in `public/sw.js` and bump `SHELL_CACHE` to `'fleetops-shell-v5'` (precache list changed). `node --check public/sw.js && npx eslint public/sw.js`.

- [ ] **Step 6:** `npx tsc --noEmit && npm run lint`. Browser smoke on the dev server: open `/m/sync` (empty state), then with DevTools offline submit a claim, revisit `/m/sync` → one row "Customer claim · PARKING · $x", Waiting; Retry disabled offline; go online → row disappears.

- [ ] **Step 7: Commit**

```bash
git add "src/app/m/(app)/sync/page.tsx" "src/app/m/(app)/sync/_components/QueuedItemRow.tsx" src/components/mobile/OfflineBanner.tsx src/components/mobile/BottomNav.tsx public/sw.js
git commit -m "feat(mobile): /m/sync screen — queued items with retry/discard, session-expired prompt, banner + nav links" -- "src/app/m/(app)/sync/page.tsx" "src/app/m/(app)/sync/_components/QueuedItemRow.tsx" src/components/mobile/OfflineBanner.tsx src/components/mobile/BottomNav.tsx public/sw.js
```

---

### Task 4: Photo uploads report rejections instead of dropping them

**Files:**
- Modify: `src/lib/mobile/photoUpload.ts`, `src/lib/mobile/photoUpload.test.ts`
- Modify: `src/app/m/(app)/assignments/breakdown/[id]/useBreakdownReport.ts`, `src/app/m/(app)/assignments/detailing/[id]/page.tsx` (main photos in `handleSave`/`handleSubmit` only), `src/app/m/(app)/claims/new/page.tsx`

- [ ] **Step 1: Failing tests** (append to `photoUpload.test.ts`):
```ts
  it('detailed: 413 keeps the photo in `rejected`, 503 queues it, 200 returns its url', async () => {
    const photos = [pick('a.jpg'), pick('b.jpg'), pick('c.jpg')];
    let call = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      call += 1;
      if (call === 1) return Promise.resolve(new Response('', { status: 413 }));
      if (call === 2) return Promise.resolve(new Response('', { status: 503 }));
      return Promise.resolve(new Response(JSON.stringify({ success: true, data: '/uploads/c.jpg' }), { status: 200 }));
    });
    const result = await uploadOrQueuePhotosDetailed(photos, 'tok');
    expect(result.urls).toEqual(['/uploads/c.jpg']);
    expect(result.queued).toBe(1);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]).toMatchObject({ status: 413 });
    expect(result.rejected[0].photo.file.name).toBe('a.jpg');
    expect(enqueueMock).toHaveBeenCalledOnce();
  });

  it('uploadOrQueuePhotos keeps its string[] contract', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true, data: '/uploads/x.jpg' }), { status: 200 }));
    expect(await uploadOrQueuePhotos([pick('x.jpg')], 'tok')).toEqual(['/uploads/x.jpg']);
  });
```
(`pick(name)` = whatever fixture builder the file already has; reuse.)

- [ ] **Step 2: Implement**
```ts
export interface RejectedPhoto {
  photo: PickedPhoto;
  /** HTTP status the server answered with (4xx). */
  status: number;
}

export interface PhotoUploadResult {
  /** Public URLs of photos uploaded now. */
  urls: string[];
  /** Photos parked in the offline queue (offline, no token, network error, timeout, or 5xx/429). */
  queued: number;
  /** Photos the server refused with a 4xx (e.g. 413 too large). Keep them in the form so the runner can act. */
  rejected: RejectedPhoto[];
}

/** Transient server answers are queued for a later replay; other 4xx are handed back to the caller. */
const TRANSIENT_STATUSES = new Set([429, 500, 502, 503, 504]);
```
Rename the current body into `uploadOrQueuePhotosDetailed(photos, token, fields?): Promise<PhotoUploadResult>`; in the per-photo mapper return a discriminated result (`{ url } | { queued: true } | { rejected: status }`), and on `!res.ok`: if `TRANSIENT_STATUSES.has(res.status)` → `queuePhoto` + `{ queued }` (log with `console.warn`), else `console.error(...)` + `{ rejected: res.status }`. Aggregate. Then:
```ts
/** Back-compat: URLs only. Prefer `uploadOrQueuePhotosDetailed` where the form can keep rejected picks. */
export async function uploadOrQueuePhotos(photos, token, fields?): Promise<string[]> {
  return (await uploadOrQueuePhotosDetailed(photos, token, fields)).urls;
}
```
`uploadBreakdownPhotos` gets a sibling `uploadBreakdownPhotosDetailed` with the same signature returning `PhotoUploadResult`.

- [ ] **Step 3: Forms** — surface rejections, keep the picks:
- `useBreakdownReport.ts`: use the detailed variants on both paths; collect `rejected` into a mutation result field? Simpler: the hook takes a new callback prop `onPhotosRejected: (rejected: RejectedPhoto[]) => void`; the page passes `(r) => { setPhotos(r.map((x) => x.photo)); setSubmitError(\`${r.length} photo(s) were refused by the server (too large?). Kept here — retry or remove them.\`); }`. When `rejected.length > 0` the report itself still succeeded/queued; keep navigating? No — if photos were rejected, do NOT navigate away (so the runner can act): the hook should return normally but the page's `onSuccess` should skip `router.replace` when `onPhotosRejected` fired. Implement with a ref flag in the hook (`rejectedRef`), checked in `onSuccess`.
- Detailing page `handleSave` and `handleSubmit`: use `uploadDetailingPhotosDetailed` (add to `_lib/uploadDetailingPhotos.ts`, mirroring the wrapper) for the main `photos`; after the save/submit, `setPhotos(result.rejected.map((r) => r.photo))` instead of `setPhotos([])` and, if any rejected, `setSubmitError(...)` with the same wording and (for submit) stay on the page instead of `router.replace(homePath)`.
- Claims page: same pattern; if rejected, stay on the page with the message, otherwise proceed as today.
- Checklist / expense / signature callers keep using `uploadOrQueuePhotos` (unchanged behaviour) — note in the plan deviations that they move in Phase 2b.

- [ ] **Step 4:** `npx vitest run src/lib/mobile && npx tsc --noEmit && npm run lint` → clean; `npx vitest run "src/app/m/(app)/assignments/detailing"` still green.

- [ ] **Step 5: Commit**
```bash
git commit -m "feat(mobile): photo uploads report 4xx rejections; forms keep rejected picks instead of dropping them" -- src/lib/mobile/photoUpload.ts src/lib/mobile/photoUpload.test.ts "src/app/m/(app)/assignments/breakdown/[id]/useBreakdownReport.ts" "src/app/m/(app)/assignments/breakdown/[id]/page.tsx" "src/app/m/(app)/assignments/detailing/[id]/page.tsx" "src/app/m/(app)/assignments/detailing/[id]/_lib/uploadDetailingPhotos.ts" "src/app/m/(app)/claims/new/page.tsx"
```
(stage the same paths first with `git add`.)

---

### Task 5: "Pending sync" pill on job cards

**Files:**
- Modify: `src/components/mobile/AssignmentCard.tsx`, `src/app/m/(app)/assignments/_components/AssignmentsBody.tsx` (and its parent if `items` must be threaded)

- [ ] **Step 1:** `AssignmentCard` gains `pendingSync?: boolean`; when true render `<StatusBadge tone="warning" size="sm">Pending sync</StatusBadge>` in the header row (after the type badge). Import `StatusBadge` from `@/components/ui/StatusBadge`.
- [ ] **Step 2:** In `AssignmentsBody.tsx` (or the page that owns the list), call `const { items } = useOfflineQueue();` and `const pendingKeys = useMemo(() => queuedAssignmentKeys(items), [items]);` then pass `pendingSync={pendingKeys.has(a.id) || ('dispatchId' in a && pendingKeys.has(a.dispatchId)) || ('detailingJobId' in a && typeof a.detailingJobId === 'string' && pendingKeys.has(a.detailingJobId))}` to each card. Check the `AssignmentCard` union type in `src/lib/mobile/types.ts` for the exact field names before writing the `in` checks.
- [ ] **Step 3:** `npx tsc --noEmit && npm run lint`; smoke: queue a detailing save offline → its card shows the pill; back online → pill disappears after the flush.
- [ ] **Step 4: Commit** `feat(mobile): job cards show a Pending sync pill while a queued write targets them`.

---

### Task 6: Cache-first for immutable build assets

**Files:** `public/sw.js`

- [ ] **Step 1:** In `putInCache`, when `cacheName === STATIC_CACHE`, also require `(response.headers.get('Cache-Control') || '').includes('immutable')` — production `/_next/static/**` carries it; anything else is not worth keeping. Add a comment.
- [ ] **Step 2:** In the fetch handler, route `/_next/static/` through `cacheFirst(event, request, STATIC_CACHE)` instead of `networkFirst` — a cached immutable asset is correct by construction (content-hashed URL). Keep `networkFirst` for navigations. Update the header comment. Bump `STATIC_CACHE` to `'fleetops-static-v2'` so previously cached non-immutable entries are dropped.
- [ ] **Step 3:** `node --check public/sw.js && npx eslint public/sw.js`. Commit `perf(mobile): SW serves immutable build assets cache-first`.

---

### Task 7: Verification

- [ ] **Step 1:** `npm run lint && npx tsc --noEmit && npm test` (only the 4 known `runtimeRoots` failures).
- [ ] **Step 2:** Production offline check: `pm2 stop fleetops-web-4010 && npm run build`, `npx next start -p 4012 &`, run the scratchpad `offline-check.mjs` with `BASE_URL=http://localhost:4012` extended with: (a) after the offline claim submit, `goto /m/sync` and assert one row with text `Customer claim` and `Waiting`; (b) reload the claim form offline and assert `localStorage` holds `fleetops_client_id:claim:new` is now ABSENT (cleared after the queued submit) — and for a detailing/breakdown scope, that the key persists across a reload; (c) after reconnect the `/m/sync` screen shows the empty state. Then stop the prod server and `pm2 restart fleetops-web-4010`.
- [ ] **Step 3:** Remove the test claim(s) created (dev DB) or list them in the report.

## Execution deviations (recorded during implementation, 2026-09-07)

- **Task 1 (critical, found in review):** a queued report that drains in the background never cleared its persisted client id, so a later submit from a fresh mount deduped onto the old record (report endpoints dedupe on `(mobileUserId, clientReportId)` BEFORE the 409 lock → false success; detailing reopen flow swallowed). Fix: `QueuedItem.scope` + `flushQueue` clears it on 2xx/409 drain; ids stored as `{id, ts}` with TTL (24 h jobs, 15 min `claim:new`), sweep + cap 50, `clearAllStableClientIds()` on logout; hook split into `useStableClientId.ts` so `clientId.ts` stays React-free for `queue.ts`.
- **Task 2:** `withAttempt` (pure) instead of async helper; shared `jobFromUrl`; `dispatchId` fallback for detailing-report targets (their url has no `/assignments/<id>/`). Review follow-ups: one shared polled snapshot across hook instances with signature-guarded identity (was 4× `listQueued()` per 5 s and a new `items` array each tick); `retryItem` refreshes + resets `lastFlushAt` so a tap during an auto-flush is not silently dropped; `retryAll` (resets set-aside items, then flushes); `storageError` flag; `queuedItemState` ignores network failures (`lastStatus 0`) so offline items read "Waiting"; `queuedAssignmentKeys` reads `body.fields.jobId` (queued photos); guarded `decodeURIComponent`; `formatSgd` for amounts; tests use real payload shapes (breakdown body has no `vehicleNumber`). Deferred (2b): split body/metadata stores so bookkeeping re-puts do not rewrite photo blobs; single-transaction `retryQueued`.
- **Task 3:** `fmtSgDateTime` (existing) for timestamps; `--status-danger-bg` exists. Review follow-ups: `retryAuthRejected()` called from `applySession` so 401/403 set-aside items get another chance after re-login (otherwise "send after you log in" was false); `retryQueued` also clears `lastError`/`lastStatus`; row actions surface errors; plain-English failure text; photo discard renamed Delete with permanent-loss wording; subtitle counts `pending - failed`; 403 also triggers the session prompt; aria labels; banner hidden on `/m/sync` (its fixed bar covered the header action) and its link always underlined.
- **Task 6:** immutable gate scoped to `/_next/static/` paths (not the whole `STATIC_CACHE`) so manifest/icons under `public/` still cache.
- **Task 4:** `handleDelivered` / `handleScopeCompleted` in the detailing page still use the `string[]` upload API (same photo state) — decision pending review.
- **Task 4 (re-scoped after review):** holding refused photos in React state loses them on a tab kill and conflicts with the detailing `photosLocked`/scope-completed flags on the scope-only path. New model: `uploadOrQueuePhotosDetailed` ENQUEUES a 4xx-refused photo as a pre-failed queue item (`failed: true, attempts: 1, lastStatus, lastError`) so it is durable, visible on `/m/sync` ("Needs attention") with per-item retry/delete, and never replayed automatically; every caller — including the `string[]` wrapper used by checklist/expense/signature uploads and `handleDelivered`/`handleScopeCompleted` — inherits this for free. Forms navigate as before; the banner's "need attention" count is the signal. Classification: 4xx except 429 → refused; every other non-2xx → queued transient. Queue-level exponential backoff (`min(30 s·2^attempts, 30 min)`) bounds transient replays of large blobs (Task 2 part 2). `RejectedPhoto` docs corrected (status 0 = client error, 200 = malformed body).
- **Task 2 / 3 (second review round):** the record-based backoff was inert (the transient dedupe skipped the re-put, so `attempts` never grew and the upload still fired every 30 s) → backoff state moved to an in-memory `Map` bumped on every transient outcome, cleared on success/network error/user retry; the `lastFlushAt = 0` retry trick was clobbered by the running pass's `finally` → user retries now chain behind the in-flight pass (`flushShared({ queueBehind: true })`) and return honest counts; `requestImmediateFlush()` runs after re-login so reset 401 items send at once; hook subscription moved to `useSyncExternalStore` (a poll landing between a component's render and its effect was missed); shared snapshot released on last unsubscribe. Sync screen: shows an error state when `storageError` (never "Everything is synced" with unknown state), catches Retry-all failures, surfaces retry outcome counts, renders 400/422/5xx detail bodies as a visible second line (no `title` on touch), 400 mapped, dead 409 branch removed.
- **Task 7 result (2026-09-07, production build on :4012, HEAD 19a3e1a):** lint/tsc clean; 2233 tests pass (4 pre-existing `runtimeRoots` failures); SW registered with `fleetops-shell-v5` + `fleetops-static-v2`; offline cold start renders Jobs from cache; offline navigation to precached `/m/recoveries` renders; offline claim submit queues (count 1) and `fleetops_client_id:claim:new` is cleared; `/m/sync` lists the claim offline as Waiting; on reconnect the POST replays (200), the queue drains, the claim appears in the list, and `/m/sync` shows the empty state. Test claims left in dev DB: `CLM-20260907-0001` and one more PARKING 12.50 from this run.
