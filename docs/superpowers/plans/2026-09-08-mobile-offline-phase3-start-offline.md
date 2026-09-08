# Mobile Offline — Phase 3 (start a job offline) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Shared working tree: never `git stash/reset/checkout`; stage and commit with explicit pathspecs. react-doctor must stay **100/100** at every commit. Build (`next build`) only when no vitest run is in flight.

**Goal:** A driver with no connectivity can open a job they never opened online, start it, fill it in, and Save/Submit — with check-in and start queued and replayed in order ahead of the form writes.

**Architecture:** Check-in and Start become queue-aware writes through the existing `submitOrQueue` (Module G). A small `jobStart.ts` runs them as an ordered pair: if check-in had to be queued, start is force-queued behind it (never sent live out of order). The queue replays in `createdAt` order and halts a pass on network error, so check-in is always *attempted* first; a check-in skipped for another reason (claimed by the other replayer, in backoff, set aside) does not hold start back — acceptable because the start route does not depend on IN_PROGRESS. The detailing form and the breakdown check-in gate treat a *queued* start exactly like a sent one for local state (fields unlock, clock stamped locally) and show the existing amber "Saved offline" flash. No server changes: both endpoints are already idempotent for state (IN_PROGRESS flip, `pick_up_by`/clock only when blank, per-visit `startedAt` only when unset); a replayed check-in can at worst duplicate one "Checked in" timeline event in the rare lost-response case — same class as today's Start re-press.

**Tech Stack:** Next.js 16 App Router, React 19, TanStack Query 5, IndexedDB queue (`src/lib/offline/queue.ts`), Vitest 4 + jsdom, Playwright against a production build (`next start -p 4012`).

**Prerequisite:** branch `feat/mobile-static-detail-routes` (static `?id=` detail routes, commit `a97c1b5`) — every `/m` screen is precached, so the detail screens open offline. This plan builds on top of it.

**Out of scope (follow-ups, see the end):** Delivered / Collected / Return milestones, recovery Accept/Status/Assign, voucher Sign/Send/Redeem/Void.

---

## File map

| File | Responsibility |
|------|----------------|
| `src/lib/offline/submitOrQueue.ts` | + `forceQueue` option: skip the live attempt and park the item (ordering behind an already-queued predecessor). |
| `src/lib/offline/submitOrQueue.forceQueue.test.ts` | New. Proves `forceQueue` enqueues without touching the network. |
| `src/lib/offline/jobStart.ts` | New. `checkInOrQueue(id)` and `startJobOrQueue(id, {visitKey})` — the ordered check-in → start pair. |
| `src/lib/offline/jobStart.test.ts` | New. Ordering + id + kind contract. |
| `src/lib/offline/queueDescribe.ts` | Labels for the two new kinds on `/m/sync`. |
| `src/lib/offline/queueDescribe.test.ts` | + cases for the new kinds. |
| `src/components/mobile/MobileCheckInGate.tsx` | Breakdown form gate: opens the form on sent **or** queued check-in. |
| `src/components/mobile/MobileCheckInGate.test.tsx` | New. |
| `src/app/m/(app)/assignments/detailing/page.tsx` | `handleStart` → `startJobOrQueue`; queued start unlocks the form locally. |
| `src/app/m/(app)/sync/_components/QueuedItemRow.tsx`, `src/app/m/(app)/sync/page.tsx` (+ tests) | Task 7: kind-aware copy / Retry / session-expired handling for the two new kinds. |
| `docs/superpowers/plans/2026-09-08-mobile-offline-phase3-start-offline.md` | This plan; append "Deviations / verification" at the end. |

Queue item ids (also the server dedupe identity — there is none server-side for these two, so the id only dedupes the *queue*):

| Write | Queue id | kind | url |
|-------|----------|------|-----|
| check-in | `${assignmentId}:check-in` | `job-check-in` | `/api/mobile/assignments/${assignmentId}/check-in` |
| start | `${assignmentId}:start` or `${assignmentId}:start:${visitKey}` | `job-start` | `/api/mobile/assignments/${assignmentId}/start` |

Re-queueing the same id overwrites the body and bumps `createdAt` (documented `submitOrQueue` behaviour) — so tapping Start twice offline yields one check-in + one start, both ordered before any later Save (`flushQueue` replays in `createdAt` order and stops at the first network error).

---

### Task 1: `/m/sync` labels for the new kinds

**Files:**
- Modify: `src/lib/offline/queueDescribe.ts:11-19` (KIND_LABELS) and the `switch` in `describeQueuedItem`
- Test: `src/lib/offline/queueDescribe.test.ts`

- [ ] **Step 1: Write the failing tests**

Append inside the existing `describe('describeQueuedItem', …)` block in `src/lib/offline/queueDescribe.test.ts`:

```ts
  it('labels a queued check-in by its job (url-derived, body is empty)', () => {
    const d = describeQueuedItem({
      ...base,
      id: 'J9:check-in',
      kind: 'job-check-in',
      url: '/api/mobile/assignments/J9/check-in',
      body: {},
    } as QueuedItem);
    expect(d.label).toBe('Check-in');
    expect(d.target).toBe('job J9');
  });

  it('labels a queued start by its job', () => {
    const d = describeQueuedItem({
      ...base,
      id: 'J9:start:0',
      kind: 'job-start',
      url: '/api/mobile/assignments/J9/start',
      body: {},
    } as QueuedItem);
    expect(d.label).toBe('Start job');
    expect(d.target).toBe('job J9');
  });
```

And inside the existing `describe('queuedAssignmentKeys', …)` block (create the block if it does not exist — the export is already tested in this file):

```ts
  it('drives the Pending-sync pill from a queued check-in / start (url only, no body id)', () => {
    const keys = queuedAssignmentKeys([
      { ...base, id: 'J9:check-in', kind: 'job-check-in', url: '/api/mobile/assignments/J9/check-in', body: {} } as QueuedItem,
      { ...base, id: 'J9:start', kind: 'job-start', url: '/api/mobile/assignments/J9/start', body: {} } as QueuedItem,
    ]);
    expect(keys.has('J9')).toBe(true);
  });
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/lib/offline/queueDescribe.test.ts`
Expected: the two label tests FAIL (`expected 'job-check-in' to be 'Check-in'`); the pill test PASSES already (`jobFromUrl` handles it) — that one is a regression guard.

- [ ] **Step 3: Implement**

In `src/lib/offline/queueDescribe.ts`, extend `KIND_LABELS`:

```ts
const KIND_LABELS: Record<string, string> = {
  'breakdown-report': 'Breakdown report',
  'detailing-report': 'Detailing report',
  'detailing-save': 'Detailing save',
  'customer-claim': 'Customer claim',
  'mobile-photo': 'Photo',
  'voucher-draft': 'Voucher draft',
  'recovery-create': 'New recovery job',
  'job-check-in': 'Check-in',
  'job-start': 'Start job',
};
```

Add a case to the `switch` in `describeQueuedItem`, directly above `default:`:

```ts
    case 'job-check-in':
    case 'job-start': {
      // Both carry an empty body — the job id only lives in the url.
      const job = jobFromUrl(item.url);
      return { label, target: job ? `job ${job}` : '' };
    }
```

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run src/lib/offline/queueDescribe.test.ts`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/offline/queueDescribe.ts src/lib/offline/queueDescribe.test.ts
git commit -m "feat(offline): sync-screen labels for queued job check-in and start"
```

---

### Task 2: `forceQueue` on `submitOrQueue` + the ordered `jobStart` pair

**Files:**
- Modify: `src/lib/offline/submitOrQueue.ts` (`SubmitOrQueueInput`, the `isBrowserOffline()` early return)
- Create: `src/lib/offline/submitOrQueue.forceQueue.test.ts`
- Create: `src/lib/offline/jobStart.ts`
- Create: `src/lib/offline/jobStart.test.ts`

- [ ] **Step 1: Write the failing `forceQueue` test**

Create `src/lib/offline/submitOrQueue.forceQueue.test.ts` (jsdom, like the existing `submitOrQueue.test.ts` — `navigator.onLine` defaults to `true` there):

```ts
/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const enqueueMock = vi.fn();
vi.mock('./queue', () => ({
  enqueue: (...args: unknown[]) => enqueueMock(...args),
  markInFlight: vi.fn(),
  clearInFlight: vi.fn(),
  removeQueued: vi.fn(),
  claimQueued: vi.fn(),
  releaseClaim: vi.fn(),
  CLAIM_GRACE_MS: 10_000,
}));

const mobileRequestMock = vi.fn();
vi.mock('@/lib/mobile/client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/mobile/client')>('@/lib/mobile/client');
  return { ...actual, mobileRequest: (...args: unknown[]) => mobileRequestMock(...args) };
});

import { submitOrQueue } from './submitOrQueue';

beforeEach(() => {
  enqueueMock.mockReset().mockResolvedValue(undefined);
  mobileRequestMock.mockReset().mockResolvedValue({ ok: true });
});

describe('submitOrQueue forceQueue', () => {
  it('queues without a network attempt even when the browser reports online', async () => {
    const outcome = await submitOrQueue({
      id: 'J1:start',
      url: '/api/mobile/assignments/J1/start',
      body: {},
      kind: 'job-start',
      forceQueue: true,
    });
    expect(outcome).toEqual({ status: 'queued' });
    expect(mobileRequestMock).not.toHaveBeenCalled();
    expect(enqueueMock).toHaveBeenCalledTimes(1);
    expect(enqueueMock.mock.calls[0][0]).toMatchObject({
      id: 'J1:start',
      url: '/api/mobile/assignments/J1/start',
      method: 'POST',
      kind: 'job-start',
    });
  });

  it('still sends live when forceQueue is absent', async () => {
    const outcome = await submitOrQueue({
      id: 'J1:start',
      url: '/api/mobile/assignments/J1/start',
      body: {},
      kind: 'job-start',
    });
    expect(outcome).toEqual({ status: 'sent', data: { ok: true } });
    expect(mobileRequestMock).toHaveBeenCalledTimes(1);
    expect(enqueueMock).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/lib/offline/submitOrQueue.forceQueue.test.ts`
Expected: first test FAILS (`expected "spy" to not be called` on `mobileRequestMock`); TypeScript also flags `forceQueue` as an unknown property.

- [ ] **Step 3: Implement `forceQueue`**

In `src/lib/offline/submitOrQueue.ts`, add to `SubmitOrQueueInput` after `conflictOn409`:

```ts
  /**
   * Park the item WITHOUT attempting a live send, regardless of
   * `navigator.onLine`. For a write that must stay ordered behind an
   * earlier write that was itself just queued (e.g. Start behind a queued
   * Check-in — `jobStart.ts`): sending it live now would land it on the
   * server BEFORE its predecessor replays. `flushQueue` replays in
   * `createdAt` order and stops at the first network error, so queueing
   * both preserves the order.
   */
  forceQueue?: boolean;
```

Destructure it and use it — replace

```ts
  const { id, url, method = 'POST', body, kind, timeoutMs, scope, conflictOn409 } = input;
```

with

```ts
  const { id, url, method = 'POST', body, kind, timeoutMs, scope, conflictOn409, forceQueue } = input;
```

and replace

```ts
  if (isBrowserOffline()) return queueIt();
```

with

```ts
  if (forceQueue || isBrowserOffline()) return queueIt();
```

Also add one bullet to the module doc's outcome list at the top of the file:

```
 *  - `forceQueue: true` on the input     → queue, no network attempt (ordering
 *                                         behind an already-queued predecessor)
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/lib/offline/submitOrQueue.forceQueue.test.ts src/lib/offline/submitOrQueue.test.ts`
Expected: all PASS (the existing suite must be untouched by the change).

- [ ] **Step 5: Write the failing `jobStart` test**

Create `src/lib/offline/jobStart.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const submitOrQueueMock = vi.fn();
vi.mock('./submitOrQueue', () => ({
  submitOrQueue: (...args: unknown[]) => submitOrQueueMock(...args),
}));

import { checkInOrQueue, startJobOrQueue } from './jobStart';

const START_DATA = { attendedBy: 'Driver One', detailDate: '2026-09-08', startTime: '09:15', visitStarted: true };

beforeEach(() => submitOrQueueMock.mockReset());

describe('checkInOrQueue', () => {
  it('posts the check-in through submitOrQueue with a stable per-job id', async () => {
    submitOrQueueMock.mockResolvedValueOnce({ status: 'sent', data: { success: true } });
    await expect(checkInOrQueue('J9')).resolves.toBe('sent');
    expect(submitOrQueueMock).toHaveBeenCalledWith({
      id: 'J9:check-in',
      url: '/api/mobile/assignments/J9/check-in',
      body: {},
      kind: 'job-check-in',
    });
  });

  it('reports queued when submitOrQueue parked it', async () => {
    submitOrQueueMock.mockResolvedValueOnce({ status: 'queued' });
    await expect(checkInOrQueue('J9')).resolves.toBe('queued');
  });

  it('encodes the job id in the url', async () => {
    submitOrQueueMock.mockResolvedValueOnce({ status: 'sent', data: {} });
    await checkInOrQueue('a/b');
    expect(submitOrQueueMock.mock.calls[0][0]).toMatchObject({ url: '/api/mobile/assignments/a%2Fb/check-in' });
  });
});

describe('startJobOrQueue', () => {
  it('sends check-in then start live, returning the start data', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: { success: true } })
      .mockResolvedValueOnce({ status: 'sent', data: START_DATA });
    const outcome = await startJobOrQueue('J9');
    expect(outcome).toEqual({ status: 'sent', data: START_DATA });
    expect(submitOrQueueMock).toHaveBeenNthCalledWith(1, expect.objectContaining({ kind: 'job-check-in', id: 'J9:check-in' }));
    expect(submitOrQueueMock).toHaveBeenNthCalledWith(2, {
      id: 'J9:start',
      url: '/api/mobile/assignments/J9/start',
      body: {},
      kind: 'job-start',
    });
  });

  it('force-queues start behind a queued check-in so the order survives replay', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'queued' })
      .mockResolvedValueOnce({ status: 'queued' });
    const outcome = await startJobOrQueue('J9');
    expect(outcome).toEqual({ status: 'queued' });
    expect(submitOrQueueMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ kind: 'job-start', forceQueue: true }));
  });

  it('reports queued when only the start itself had to be queued', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: { success: true } })
      .mockResolvedValueOnce({ status: 'queued' });
    await expect(startJobOrQueue('J9')).resolves.toEqual({ status: 'queued' });
    expect(submitOrQueueMock.mock.calls[1][0]).not.toHaveProperty('forceQueue');
  });

  it('scopes the start id per visit when a visitKey is given', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: {} })
      .mockResolvedValueOnce({ status: 'sent', data: START_DATA });
    await startJobOrQueue('J9', { visitKey: '1' });
    expect(submitOrQueueMock.mock.calls[1][0]).toMatchObject({ id: 'J9:start:1' });
  });

  it('propagates a server rejection (403 / 409) unchanged', async () => {
    const err = Object.assign(new Error('Replacement decision pending'), { status: 409 });
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: {} })
      .mockRejectedValueOnce(err);
    await expect(startJobOrQueue('J9')).rejects.toBe(err);
  });
});
```

- [ ] **Step 6: Run to verify it fails**

Run: `npx vitest run src/lib/offline/jobStart.test.ts`
Expected: FAIL — `Cannot find module './jobStart'`.

- [ ] **Step 7: Implement `jobStart.ts`**

Create `src/lib/offline/jobStart.ts`:

```ts
/**
 * Start a mobile job (check-in → start) now, or queue both for replay.
 *
 * Both server endpoints are state-idempotent, so a replay is safe:
 *  - POST …/check-in  flips the job to IN_PROGRESS and fills `pick_up_by`
 *    only when blank (it also appends a "Checked in" timeline event — a
 *    replay after a LOST response can duplicate that one event; same class
 *    as today's Start re-press, accepted).
 *  - POST …/start     stamps the attender, the job clock only when blank,
 *    and `startedAt` on the caller's first un-started visit only.
 *
 * Ordering: if the check-in had to be queued, the start is FORCE-queued
 * behind it (never sent live) — `flushQueue` replays in `createdAt` order
 * and stops at the first network error, so the server always sees
 * check-in before start, and both before any Save/Submit queued later.
 *
 * Ids are deterministic per job (and per visit for start) — re-queueing the
 * same id overwrites the body and moves it to the tail (documented
 * `submitOrQueue` behaviour), so two offline Start taps still yield exactly
 * one check-in + one start. No server dedupe exists for these ids; they only
 * dedupe the queue.
 */

import { MobileApiError } from '@/lib/mobile/client';
import { submitOrQueue } from './submitOrQueue';

export const CHECK_IN_KIND = 'job-check-in';
export const START_KIND = 'job-start';

export interface StartJobResponse {
  attendedBy: string;
  detailDate?: string;
  startTime?: string;
  visitStarted?: boolean;
}

export type StartJobOutcome = { status: 'sent'; data: StartJobResponse } | { status: 'queued' };

export function checkInQueueId(assignmentId: string): string {
  return `${assignmentId}:check-in`;
}

export function startQueueId(assignmentId: string, visitKey?: string): string {
  return visitKey ? `${assignmentId}:start:${visitKey}` : `${assignmentId}:start`;
}

/** Check in to a job; `'queued'` when the write was parked for replay. */
export async function checkInOrQueue(assignmentId: string): Promise<'sent' | 'queued'> {
  const outcome = await submitOrQueue({
    id: checkInQueueId(assignmentId),
    url: `/api/mobile/assignments/${encodeURIComponent(assignmentId)}/check-in`,
    body: {},
    kind: CHECK_IN_KIND,
  });
  // Unreachable without conflictOn409 (and the check-in route never 409s) —
  // fail loudly rather than misreport a check-in that did not land.
  if (outcome.status === 'conflict') throw new MobileApiError('Check-in rejected (409)', 409);
  return outcome.status === 'queued' ? 'queued' : 'sent';
}

/**
 * Check in, then start. `visitKey` (the outstanding pair's stable `seq`)
 * scopes the start id so a second visit started offline before the first
 * replayed does not overwrite it in the queue.
 */
export async function startJobOrQueue(
  assignmentId: string,
  opts: { visitKey?: string } = {},
): Promise<StartJobOutcome> {
  const checkIn = await checkInOrQueue(assignmentId);
  const outcome = await submitOrQueue<StartJobResponse>({
    id: startQueueId(assignmentId, opts.visitKey),
    url: `/api/mobile/assignments/${encodeURIComponent(assignmentId)}/start`,
    body: {},
    kind: START_KIND,
    // The start route's ONLY 409 is the replacement gate — a real refusal,
    // not "already applied". Without this flag flushQueue / the worker would
    // treat a replayed 409 as dedupe and silently delete the item.
    conflictOn409: true,
    ...(checkIn === 'queued' ? { forceQueue: true } : {}),
  });
  if (outcome.status === 'queued') return { status: 'queued' };
  if (outcome.status === 'conflict') {
    throw new MobileApiError('Replacement decision pending — the CCE must set Yes/No before the job can start', 409);
  }
  return { status: 'sent', data: outcome.data };
}
```

- [ ] **Step 8: Run to verify it passes**

Run: `npx vitest run src/lib/offline/jobStart.test.ts`
Expected: all PASS.

- [ ] **Step 9: Commit**

```bash
git add src/lib/offline/submitOrQueue.ts src/lib/offline/submitOrQueue.forceQueue.test.ts src/lib/offline/jobStart.ts src/lib/offline/jobStart.test.ts
git commit -m "feat(offline): queue-aware job check-in and start, ordered for replay"
```

---

### Task 3: Breakdown form gate opens on a queued check-in

**Files:**
- Modify: `src/components/mobile/MobileCheckInGate.tsx`
- Create: `src/components/mobile/MobileCheckInGate.test.tsx`

The gate currently posts with `mobileApi.post`; offline that throws `MobileNetworkError` and the form never renders ("Couldn't load job / Try again"). After this task a queued check-in opens the form too — the breakdown report itself already goes through `submitOrQueue` (`useBreakdownReport.ts`), so everything downstream is offline-safe.

- [ ] **Step 1: Write the failing test**

Create `src/components/mobile/MobileCheckInGate.test.tsx`:

```tsx
/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';
import MobileCheckInGate from './MobileCheckInGate';

const checkInOrQueueMock = vi.fn();
vi.mock('@/lib/offline/jobStart', () => ({
  checkInOrQueue: (...args: unknown[]) => checkInOrQueueMock(...args),
}));

beforeEach(() => checkInOrQueueMock.mockReset());
afterEach(() => cleanup());

describe('MobileCheckInGate', () => {
  it('opens the form once the check-in is sent', async () => {
    checkInOrQueueMock.mockResolvedValueOnce('sent');
    const onCheckedIn = vi.fn();
    render(<MobileCheckInGate jobId="J9" onCheckedIn={onCheckedIn} />);
    expect(screen.getByText('Checking in…')).toBeInTheDocument();
    await waitFor(() => expect(onCheckedIn).toHaveBeenCalledTimes(1));
    expect(checkInOrQueueMock).toHaveBeenCalledWith('J9');
  });

  it('opens the form when the check-in was queued offline', async () => {
    checkInOrQueueMock.mockResolvedValueOnce('queued');
    const onCheckedIn = vi.fn();
    render(<MobileCheckInGate jobId="J9" onCheckedIn={onCheckedIn} />);
    await waitFor(() => expect(onCheckedIn).toHaveBeenCalledTimes(1));
  });

  it('shows the server rejection with a retry that checks in again', async () => {
    checkInOrQueueMock
      .mockRejectedValueOnce(new MobileApiError('Only the assigned SRT can start this job', 403))
      .mockResolvedValueOnce('sent');
    const onCheckedIn = vi.fn();
    render(<MobileCheckInGate jobId="J9" jobLabel="GBC68R" onCheckedIn={onCheckedIn} />);
    await screen.findByText("Couldn't load job");
    expect(screen.getByText('Only the assigned SRT can start this job')).toBeInTheDocument();
    expect(screen.getByText('GBC68R')).toBeInTheDocument();
    expect(onCheckedIn).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    });
    await waitFor(() => expect(onCheckedIn).toHaveBeenCalledTimes(1));
    expect(checkInOrQueueMock).toHaveBeenCalledTimes(2);
  });
});
```

`MobileApiError` is `new MobileApiError(message, status)` (`src/lib/mobile/client.ts:48`).

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/components/mobile/MobileCheckInGate.test.tsx`
Expected: the "sent" test FAILS because the component never calls the mocked `checkInOrQueue` (it still calls `mobileApi.post`, which hits the network in jsdom and rejects → "Couldn't load job").

- [ ] **Step 3: Implement**

In `src/components/mobile/MobileCheckInGate.tsx`:

Replace the import line

```ts
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
```

with

```ts
import { MobileApiError } from '@/lib/mobile/client';
import { checkInOrQueue } from '@/lib/offline/jobStart';
```

Replace both occurrences of

```ts
        await mobileApi.post(`/api/mobile/assignments/${jobId}/check-in`, {});
```

with

```ts
        // Sent now, or queued for replay when offline — either way the form
        // opens; the report itself is queue-aware too (useBreakdownReport).
        await checkInOrQueue(jobId);
```

Update the component doc comment's last sentence to:

```
 * On success (sent, or queued while offline — Module G) the job flips to
 * IN_PROGRESS and a check-in event lands in the CCE "Runner Progress" panel;
 * a server rejection (e.g. 403 for a non-assigned SRT) offers a retry.
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/components/mobile/MobileCheckInGate.test.tsx`
Expected: 3 PASS.

- [ ] **Step 5: Lint + commit**

Run: `npx eslint src/components/mobile/MobileCheckInGate.tsx src/components/mobile/MobileCheckInGate.test.tsx`
Expected: no output.

```bash
git add src/components/mobile/MobileCheckInGate.tsx src/components/mobile/MobileCheckInGate.test.tsx
git commit -m "feat(mobile): breakdown check-in gate opens the form on a queued offline check-in"
```

---

### Task 4: Detailing / recovery form starts offline

**Files:**
- Modify: `src/app/m/(app)/assignments/detailing/page.tsx` — imports (`:22-26`), `doStart` + `handleStart` (`:535-571`), and the `useMobileAuth()` destructure (`:65`)

Today `handleStart` posts check-in then `doStart` posts start, both via `mobileApi.post`. Offline both throw, `submitError` is set, the footer falls to `'not-started'` (Start Job button) and `fieldsLocked` stays true (`detailingFormFlags.ts:201`: `fieldsLocked = jobLockedForMe || notStarted || …`). After this task a queued start flips the same local state a sent start does — `attendedBy`, `visitStarted`, the read-only clock — so `notStarted` becomes false, fields unlock, and Save/Submit (already queue-aware) work.

There are no page-level tests for this file; the behaviour is verified end-to-end in Task 5. Keep the diff to the two functions below.

- [ ] **Step 1: Import the helper**

Add after line 24 (`import { submitOrQueue } …`):

```ts
import { startJobOrQueue } from '@/lib/offline/jobStart';
```

`todaySg` (`@/lib/sgTime`) and `nowSgClock` (`./_lib/formDefaults`) are already imported at lines 27 and 14.

- [ ] **Step 2: Expose the signed-in user's name**

Line 65 currently reads:

```ts
  const { user: mobileUser, logout } = useMobileAuth();
```

Leave it; `mobileUser` is what the queued path stamps as the local attender below (`mobileUser?.fullName ?? mobileUser?.email ?? 'You'`). `MobileUser` (`src/lib/mobile/types.ts:15`) has `fullName: string` and `email: string`.

- [ ] **Step 3: Replace `doStart` + `handleStart`**

Delete the current `doStart` (lines 538–556) and `handleStart` (lines 557–571) and put this in their place:

```ts
  /** Local mirror of a start — identical for a sent and a queued start. */
  function applyStart(res: { attendedBy: string; detailDate?: string; startTime?: string }) {
    setAttendedBy(res.attendedBy);
    // Per-visit gate: this visit is now started (no-op for legacy jobs).
    setVisitStarted((prev) => (prev == null ? prev : true));
    // Start also starts the job clock — Detail Date + Start Time (SGT);
    // mirror them into the read-only Schedule fields.
    setForm((prev) => ({
      ...prev,
      ...(res.detailDate ? { detailDate: res.detailDate } : {}),
      ...(res.startTime ? { startTime: res.startTime } : {}),
    }));
  }

  // Start: check in (tracker events + Pick Up By) AND stamp this CCR/SRT as
  // the job's attender. Viewing a job records nothing — only Start does.
  // Offline (or a dead link) both writes are queued in order and the form
  // proceeds on the local mirror: the server stamps the clock only when
  // blank, so stamping "now" locally matches what the replay will persist
  // on a job that was never clocked.
  async function handleStart() {
    if (starting) return;
    setSubmitError('');
    setStarting(true);
    try {
      const outcome = await startJobOrQueue(
        assignmentId,
        currentVisitPair ? { visitKey: String(currentVisitPair.seq) } : {},
      );
      if (outcome.status === 'sent') {
        applyStart(outcome.data);
        return;
      }
      applyStart({
        attendedBy: mobileUser?.fullName || mobileUser?.email || 'You',
        // Detail Date already defaults to today; only Start Time can be blank.
        ...(form.startTime ? {} : { startTime: nowSgClock() }),
      });
      setOfflineFlash(true);
      setTimeout(() => setOfflineFlash(false), 4000);
    } catch (err) {
      setSubmitError(
        err instanceof MobileApiError ? err.message : 'Failed to start. Please try again.',
      );
    } finally {
      setStarting(false);
    }
  }
```

`workshopPairs`, `form`, `setForm`, `setAttendedBy`, `setVisitStarted`, `setOfflineFlash`, `setSubmitError`, `starting`/`setStarting` all exist in this component already (see `page.tsx:111-136`). `MobileApiError` stays imported; `mobileApi` is still used by other handlers in the file — do not remove that import.

- [ ] **Step 4: Typecheck + lint**

Run: `npx tsc --noEmit --pretty false && npx eslint "src/app/m/(app)/assignments/detailing/page.tsx"`
Expected: no output.

- [ ] **Step 5: react-doctor stays 100**

Run: `npx -y react-doctor . --yes 2>&1 | grep -E "Score|issue"`
Expected: `Score: 100 / 100`. The `applyStart` extraction removes an `await` from the setState chain, which can only lower the giant-component count, not add rules.

- [ ] **Step 6: Commit**

```bash
git add "src/app/m/(app)/assignments/detailing/page.tsx"
git commit -m "feat(mobile): detailing form starts offline — queued check-in/start unlock the form locally"
```

---

### Task 5: End-to-end verification on a production build

**Files:**
- Create (scratchpad, not committed): `<scratchpad>/offline-start.mjs`
- Uses: `<scratchpad>/session.mjs` + `session.json` (driver1 session from the 2026-09-07/08 sessions — copy from `/private/tmp/claude-1728365160/-Users-eliyazar-fleetops-command-center/eb4bbc08-93bb-4084-9758-c2b5b72d5640/scratchpad/`, or mint a new one via `POST /api/mobile/auth/login`)

The dev DB has one detailing job in driver1's recovery lane (`GBC68R`, id `cmtqw5w50149183fffffec8e5`, already started once — `attendedBy` set, visit 0 `startedAt` set). To exercise the not-started path you need a job **without** `attended_by` / without `startedAt` on driver1's pair. Either create one from the Command Center (assign to driver1) or reset the existing one on the dev DB first:

```sql
-- dev DB only. Clears the job-level attender + the visit-0 start stamp so the form auto-starts again.
UPDATE fc_detailing_jobs
SET attended_by = NULL, attended_at = NULL, status = 'DISPATCHED', runner_status = NULL
WHERE id = 'cmtqw5w50149183fffffec8e5';
-- then strip startedAt/startedBy from the pair(s) in workshop_scopes JSON for the same row (edit the JSON; the app's normalizeWorkshopScopes tolerates missing keys).
```

- [ ] **Step 1: Build and start prod on 4012**

Run (from the repo root, with no vitest running):

```bash
npx next build && (nohup npx next start -p 4012 > /tmp/prod-4012.log 2>&1 & echo $! > /tmp/prod.pid)
```

Expected: build prints `○ /m/assignments/detailing` etc. as static; `curl -sf http://localhost:4012/m/login -o /dev/null` succeeds within ~5 s.

- [ ] **Step 2: Write the script**

Create `<scratchpad>/offline-start.mjs`:

```js
// Offline START verification: open a never-started job offline, let it auto-start (queued),
// type + Save (queued), then reconnect and confirm the replay order + server state.
import { chromium } from 'playwright';
import { token, user } from './session.mjs';
const BASE = process.env.BASE_URL ?? 'http://localhost:4012';
const JOB = process.env.JOB_ID; // a driver1 job with no attended_by / no startedAt on their pair
if (!JOB) throw new Error('JOB_ID env required');
const results = [];
const check = (l, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${l}${extra ? ': ' + extra : ''}`); };
const hdr = { Authorization: `Bearer ${token}` };
const job = async () => (await (await fetch(`${BASE}/api/mobile/assignments`, { headers: hdr })).json()).data?.find((a) => a.id === JOB)
  ?? (await (await fetch(`${BASE}/api/mobile/recoveries/job/${JOB}`, { headers: hdr })).json()).data;

const before = await job();
check('precondition: job not started on server', !before?.attendedBy, JSON.stringify({ attendedBy: before?.attendedBy ?? null }));

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
const page = await context.newPage();
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
const queue = () => page.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open('fleetops-offline');
  req.onsuccess = () => { const s = req.result.transaction('queue', 'readonly').objectStore('queue').getAll(); s.onsuccess = () => resolve(s.result.sort((a, b) => a.createdAt - b.createdAt).map((i) => `${i.kind}${i.failed ? '(failed)' : ''}`)); s.onerror = () => resolve(['err']); };
  req.onerror = () => resolve(['err']);
}));

// 1. Online: session + list only. The job itself is NOT opened online.
await page.goto(`${BASE}/m/login`, { waitUntil: 'domcontentloaded' });
await page.evaluate(([t, u]) => { localStorage.setItem('fleetops_mobile_token', t); localStorage.setItem('fleetops_mobile_user', JSON.stringify(u)); }, [token, user]);
await page.goto(`${BASE}/m/assignments`, { waitUntil: 'networkidle' });
await page.goto(`${BASE}/m/recoveries`, { waitUntil: 'networkidle' });
await page.waitForTimeout(4000); // SW install + persister flush

// 2. Offline: open the job cold. Auto-start must queue and unlock the form.
await context.setOffline(true);
await page.goto(`${BASE}/m/assignments/detailing?id=${JOB}`, { waitUntil: 'domcontentloaded' });
await page.getByText(/Recovery Form|Detailing Form/).first().waitFor({ timeout: 20_000 });
await page.waitForTimeout(3000);
check('offline: "Saved offline" flash after auto-start', await page.getByText(/Saved offline/).first().isVisible().catch(() => false));
const q1 = await queue();
check('offline: queue holds check-in then start, in order', q1.join(',') === 'job-check-in,job-start', q1.join(','));
check('offline: no Start Job button (form treats itself as started)', !(await page.getByRole('button', { name: /^Start Job$/ }).isVisible().catch(() => false)));
const jobPic = page.getByLabel(/Job PIC/i).first();
check('offline: fields unlocked', await jobPic.isEnabled().catch(() => false));
await jobPic.fill('Offline start check');
await page.getByRole('button', { name: /^Save/ }).first().click();
await page.waitForTimeout(2000);
const q2 = await queue();
check('offline: save queued AFTER start', q2.join(',') === 'job-check-in,job-start,detailing-save', q2.join(','));

// 3. Reload offline — the queued start must still count as started (attendedBy mirrored from cache? No: the
//    card still says not started, so auto-start fires again and re-queues onto the SAME ids — no growth).
await page.goto(`${BASE}/m/assignments/detailing?id=${JOB}`, { waitUntil: 'domcontentloaded' });
await page.getByText(/Recovery Form|Detailing Form/).first().waitFor({ timeout: 20_000 });
await page.waitForTimeout(3000);
const q3 = await queue();
check('offline reload: queue does not grow (stable ids)', q3.length === 3, q3.join(','));

// 4. Reconnect: flush, then confirm server state.
await context.setOffline(false);
await page.goto(`${BASE}/m/sync`, { waitUntil: 'networkidle' });
for (let i = 0; i < 20 && (await queue()).length > 0; i++) await page.waitForTimeout(1500);
const q4 = await queue();
check('online: queue drained', q4.length === 0, q4.join(','));
const after = await job();
check('server: job started by driver', Boolean(after?.attendedBy), JSON.stringify({ attendedBy: after?.attendedBy ?? null }));
check('server: save landed after start (draft holds the offline text)', JSON.stringify(after ?? {}).includes('Offline start check'));
await browser.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
```

Note on step 3 of the script: after an offline reload the cached card still says "not started" (the server never saw the start), so auto-start fires again. Because the ids are stable (`J:check-in`, `J:start:0`) the re-queue overwrites the existing items instead of adding new ones — that is the assertion. If the job has no `mine` pair (legacy job) the start id is `J:start` with the same effect.

- [ ] **Step 3: Run it**

```bash
cd <scratchpad> && ln -sfn "<repo>/node_modules" node_modules && JOB_ID=<job id> node offline-start.mjs
```

Expected: `N/N passed`. On a FAIL, read the printed queue kinds first — the most likely defect is a start sent live ahead of a queued check-in (ordering), which the `forceQueue` path in Task 2 prevents.

- [ ] **Step 4: Also re-run the Phase-2 route check**

```bash
node <scratchpad>/offline-static-routes.mjs
```

Expected: `17/17 passed` (no regression in the static-route work this builds on).

- [ ] **Step 5: Stop the server**

```bash
kill $(cat /tmp/prod.pid)
```

---

### Task 6: Docs, memory, full suite, commit

**Files:**
- Modify: `docs/superpowers/plans/2026-09-08-mobile-offline-phase3-start-offline.md` (append "Deviations / verification")
- Modify: memory `offline-mobile.md` (project memory dir for `~/Documents/MX Project/fleetops-command-center`)

- [ ] **Step 1: Full suite**

Run: `npx vitest run 2>&1 | tail -6`
Expected: everything passes except the pre-existing 4 failures in `src/lib/runtimeRoots.test.ts` (Windows-path expectations, unrelated — fails on `main` too).

- [ ] **Step 2: Append the verification record to this plan**

Add a `## Deviations / verification` section at the end listing: the Playwright run output line (`N/N passed`), the job id used, any deviation from the steps above and why.

- [ ] **Step 3: Update project memory**

In `offline-mobile.md`, add a **Phase 3 (2026-09-08)** paragraph: check-in/start queue-aware via `src/lib/offline/jobStart.ts` (ids `${id}:check-in`, `${id}:start[:visit]`, kinds `job-check-in`/`job-start`), `forceQueue` on `submitOrQueue`, gate + detailing form open/start offline, remaining online-only writes (Delivered/Collected/Return, recovery Accept/Status/Assign/lead-action, voucher Sign/Send/Redeem/Void), and the known limitation below.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/plans/2026-09-08-mobile-offline-phase3-start-offline.md
git commit -m "docs: Phase 3 offline start plan with verification record"
```

---

### Task 7: `/m/sync` reads a refused job start / check-in correctly

**Files:** `src/app/m/(app)/sync/_components/QueuedItemRow.tsx`, `src/app/m/(app)/sync/page.tsx`, their tests.

Added after the final integration review. `describeFailure` gains a kind-aware branch for `job-check-in`/`job-start` (403 → "Not the assigned SRT for this job"; `job-start` + 409 → "Waiting on the CCE replacement decision — retry once it is set"); `isDeadEndConflict` exempts `job-start` so the per-item Retry stays available (a refused start becomes retryable once the CCE decides — unlike a voucher conflict); the page's `sessionExpired` ignores 403s on those two kinds (401 still counts). Tests: row shows the new copy and keeps Retry; page does not show the re-login banner for a 403'd check-in.

## Known limitations (documented; server-side follow-up named)

A queued start can be **rejected on replay** — 403 (recovery lane: caller is not the assigned SRT) or 409 (replacement decision pending). The 403 is a permanent rejection (`flushQueue` retries a bounded number of times, then sets the item aside as `failed` on `/m/sync`); the 409 is set aside `failed` immediately because the start item carries `conflictOn409` (without it the replayer would treat 409 as dedupe and silently delete the start). Either way the driver's form already behaved as started and may have queued a Save/Submit behind it. The Save still replays (the `/save` route does not require a start), so no data is lost, but the CCE timeline will lack the start event and `attended_by` stays blank until the driver re-opens the job online. Today's gates (`replDecisionPending`, `leadCheckPending`, `suppressAutoStart` in `detailingFormFlags.ts`) already hold auto-start client-side for the cases the cached card can predict, which covers the common path. If a Submit was queued behind a refused start, the job completes with `attended_by` blank (no reopen path).

**Offline start bypasses the recovery-lane server gate on the detailing form (not the breakdown form).** The breakdown form's gate posts check-in with the dispatch *case* id; `callerMayStartRecoveryJob` looks up `fc_detailing_jobs` by id, finds no row for a case id, and allows — so that form was never server-gated (pre-existing, unchanged). The gate that exists is on the detailing / Recovery Form: `detailingFormFlags.ts` lets any non-lead SRT who opens a recovery-lane job without `?review=1` hold it, relying on the start route's 403 to stop a viewer. Offline, `startJobOrQueue` queues the pair, the form unlocks, and a queued Save/Submit replays and lands because `/save` and `/detailing-reports` run only the completion lock. No new server exposure, but a write path the server does not authorize is now reachable offline from the UI. Follow-up (server): run `callerMayStartRecoveryJob` for recovery-lane jobs in `/save` and `/detailing-reports`.

**A replayed 403 must not read as "session expired".** `/m/sync` mapped every 401/403 to "Session expired — sign in again" and raised the page-level re-login banner; re-login then `retryAuthRejected` the item for three more attempts. Task 7 makes the two job kinds exempt from that mapping.

**Local clock vs replay clock.** On a never-clocked job the server stamps Start Time with the *replay* wall clock, while the form showed the driver's local "now". In the normal offline flow a Save is queued behind the start and the save route writes `job_time` from the form, so the local stamp becomes server truth by ordering, not by design; with no Save queued the form flips to the replay time on the next online reload. Follow-up candidate: send `{ startTime }` in the start body and let the route prefer the client stamp when blank. Detail Date is not in the save route's `COLUMN_MAP`, so a start replayed after SGT midnight leaves the planner on the replay day while the form shows the offline day.

**Offline reopen re-queues the start.** The auto-start effect fires on every load while the cached card says not-started. Still offline with a Save already queued, the stable ids overwrite and move to the tail, so replay order becomes Save → check-in → start (observed in verification; harmless — `/save` only checks the completion lock, start stamps only blanks). If the queue drained while online but the card cache was never refetched, an offline reopen re-queues check-in + start and the replay appends one duplicate "Checked in" / MOBILE_STARTED event and re-bumps `attended_at`. No data corruption. Cheap mitigation for a follow-up: `setQueryData` the card's `attendedBy` after a queued start, or invalidate `['mobile-assignments']` when a `job-start` item drains.

**`/m/sync` wording for a set-aside start/check-in.** `flushQueue` and the worker stamp `lastError: 'Conflict — changed elsewhere'` on every `conflictOn409` 409 and the sync row renders it raw. For a start refused by the replacement gate the driver reads "changed elsewhere". Fixed in Task 7: `QueuedItemRow` reads the two kinds (`job-start` + 409 → "Waiting on the CCE replacement decision — retry once it is set", keeps the per-item Retry; 403 → "Not the assigned SRT for this job").

## Follow-ups (next plan)

1. Delivered / Collected / Return / scope-completed through `submitOrQueue` with per-visit ids (the server routes stamp-if-blank, so replay is safe) — unblocks the whole visit lifecycle offline.
2. Recovery Accept and voucher Send/Redeem/Void stay online-only by design (they need immediate server truth).

## Deviations / verification (2026-09-08)

**Commits on `feat/mobile-offline-phase3`:** `491d6c3` + `9aab58d` (Task 1), `dbfbe00` + `62b578b` (Task 2), `9c55875` + `3334463` (Task 3), `a91018a` + `137ae60` (Task 4), `0584bb2` (Task 7, added after the final integration review), plan docs `f8d0f4e` `f19a9e2` `0d37bc9` `e35aa90` `3acbaa9` `6d7420b`.

**Deviations from the plan as first written** (each caught by a review pass, all folded back into the task text above):
- Task 2: the start route's only 409 is the replacement gate, so the start item carries `conflictOn409: true` and a live conflict throws `MobileApiError(…, 409)`; `checkInOrQueue` throws on `'conflict'` instead of mapping it to `'sent'`. Module docs no longer claim a hard ordering guarantee.
- Task 3: the gate's mount effect depended on the inline `onCheckedIn` prop, so any parent re-render during the (now up to 45 s) pending check-in cancelled it and left "Checking in…" forever. Fixed with a callback ref and `[jobId]`-only deps; two regression tests (StrictMode, re-rendering parent) fail on the old code. A shared attempt helper was tried and reverted — react-doctor's `no-set-state-after-await-in-effect` cannot see the cancellation guard through a function call.
- Task 4: the start queue id is keyed by the visit's stable `seq` (via `currentVisitPair`), not the array index; the attender fallback uses `||` like the server; the dead Detail Date blank-check was dropped.
- Task 7 (post-review): `/m/sync` kind-aware copy + Retry for the two kinds (26 sync tests); final integration review verdict: ready to merge.

**Verification (production build, `next start -p 4012`, dev DB, driver1, job `cmtqw5w50149183fffffec8e5` reset to not-started with `reset-job.ts` before each run):**
- `offline-start.mjs`: **10/10** on the final bundle (`137ae60`). Offline cold open of the never-started job → "Saved offline" flash, queue `job-check-in, job-start`, Start Job button absent, fields unlocked; Save → queue `…, detailing-save`; offline reload → queue stays at 3 items (stable ids; order becomes `detailing-save, job-check-in, job-start`); reconnect → queue drains, server shows `attendedBy: Driver One`, `IN_PROGRESS`, draft holds the offline text. Three earlier runs: 8/10 once (drain wait of 36 s too short — the save landed after the 30 s backoff window; the server recorded no rejection), then 10/10 twice.
- `offline-static-routes.mjs` (Phase 2 static routes): **17/17**.
- `npx vitest run`: 2539 pass, 1 skipped, 4 fail — all in `src/lib/runtimeRoots.test.ts` (Windows-path expectations, pre-existing on `main`).
- tsc clean, eslint clean, react-doctor 100/100 at every commit.
