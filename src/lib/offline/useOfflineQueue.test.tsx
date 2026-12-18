// @vitest-environment jsdom

/**
 * `useOfflineQueue`'s flush coordination (Module G — phase 2a re-review).
 *
 * These behaviours only show up when a flush pass is actually in flight, so
 * they're exercised through `renderHook` rather than unit-testing
 * module-private functions directly: `flushShared`, `retryItemShared`, and
 * `retryAllShared` are not exported (only `requestImmediateFlush` is), and
 * the chaining behaviour depends on the real async interleaving between an
 * in-flight `fetch` and a second caller.
 */

import 'fake-indexeddb/auto';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearQueue, enqueue, listQueued, releaseClaim, type QueuedItem } from './queue';
import { requestImmediateFlush, useOfflineQueue } from './useOfflineQueue';

function item(id: string): QueuedItem {
  return {
    id,
    url: `/api/mobile/things/${id}`,
    method: 'POST',
    body: { hello: id },
    kind: 'thing',
    createdAt: Date.now(),
  };
}

beforeEach(async () => {
  await clearQueue();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useOfflineQueue — flush coordination', () => {
  it('a retryAll issued while a flush is in flight waits for it, then runs its own pass', async () => {
    await enqueue(item('a'));

    // The first fetch call (from the hook's mount-time opportunistic flush)
    // is held open so we can call retryAll() while a pass is still running.
    let releaseFirstFetch: (() => void) | undefined;
    const firstFetch = new Promise<Response>((_resolve, reject) => {
      releaseFirstFetch = () => reject(new TypeError('Failed to fetch'));
    });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementationOnce(() => firstFetch)
      .mockRejectedValue(new TypeError('Failed to fetch'));

    const { result, unmount } = renderHook(() => useOfflineQueue());

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    // Issued while the mount flush is still in flight — must chain behind
    // it. retryAll() itself now WAITS for both passes, so don't await it
    // yet: capture the promise and keep making assertions.
    let retryAllPromise!: Promise<{ sent: number; failed: number }>;
    act(() => {
      retryAllPromise = result.current.retryAll();
    });

    // Still only the one (stalled) fetch call — the chained request hasn't
    // run its own pass yet, it's waiting on the in-flight one.
    expect(fetchMock).toHaveBeenCalledOnce();

    // Release the stalled first attempt (a network failure — flushQueue
    // stops the pass there). The chained retryAll should now run its own
    // pass, which also hits the network-failure mock.
    releaseFirstFetch?.();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    await act(async () => {
      await retryAllPromise;
    });

    unmount();
  });

  it('retryAll fetches an item again even while it is inside its transient backoff window', async () => {
    await enqueue(item('a'));
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('boom', { status: 500 })));

    const { result, unmount } = renderHook(() => useOfflineQueue());

    // Mount-time opportunistic flush: one pass, a transient 500 seeds a 30 s
    // backoff window for this item (see queue.ts's noteTransientFailure).
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    // Immediately calling flush() again would be skipped by the backoff —
    // retryAll() must reset it first so "retry everything" really means
    // everything, not just items already flagged `failed`.
    await act(async () => {
      await result.current.retryAll();
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    unmount();
  });

  it('retryAll logs and still resets/flushes the other items when one retryQueued call fails', async () => {
    await enqueue({ ...item('a'), failed: true, retries: 3, lastStatus: 401 });
    await enqueue({ ...item('b'), failed: true, retries: 3, lastStatus: 500 });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const originalPut = IDBObjectStore.prototype.put;
    const putSpy = vi
      .spyOn(IDBObjectStore.prototype, 'put')
      .mockImplementation(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
        if ((value as { id?: string }).id === 'a') {
          throw new Error('boom');
        }
        return originalPut.call(this, value, key);
      });
    // Both items start `failed`, so the mount-time opportunistic flush skips
    // them entirely — this mock only needs to cover the trailing flush that
    // retryAll triggers for 'b' once it's reset.
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));

    const { result, unmount } = renderHook(() => useOfflineQueue());

    await act(async () => {
      await result.current.retryAll();
    });
    putSpy.mockRestore();

    // 'a's reset failed (its put threw, aborting that transaction) and it is
    // logged — but that must not stop 'b' from being reset and sent by the
    // trailing flush this same call triggers.
    expect(errorSpy).toHaveBeenCalledWith('[offline queue] failed to reset item', 'a', expect.anything());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const remaining = await listQueued();
    expect(remaining.map((i) => i.id)).toEqual(['a']);
    expect(remaining[0].failed).toBe(true);

    unmount();
  });

  it('retryItem does not fire a request, and skips flushing the rest of the queue, for an item under a LIVE claim', async () => {
    // Regression: forcing a retry while another replayer (the worker, or a
    // live submitOrQueue send) is CURRENTLY sending this exact item would
    // fire a concurrent second send of the same body — a duplicate photo
    // for /api/mobile/photos, which has no server-side dedupe. It also
    // should not force a flush pass for the REST of the queue as a side
    // effect of a dead retry click on this one item.
    await enqueue({ ...item('a'), failed: true, retries: 3, lastStatus: 500, claimedUntil: Date.now() + 60_000 });
    await enqueue({ ...item('b'), failed: true, retries: 3, lastStatus: 500 }); // genuinely retryable, not claimed.
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    const { result, unmount } = renderHook(() => useOfflineQueue());
    await waitFor(() => expect(result.current.items).toHaveLength(2));

    let outcome!: unknown;
    await act(async () => {
      outcome = await result.current.retryItem('a');
    });

    expect(outcome).toEqual({ inFlight: true });
    expect(fetchMock).not.toHaveBeenCalled();
    const items = await listQueued();
    const byId = Object.fromEntries(items.map((i) => [i.id, i]));
    expect(byId.a.failed).toBe(true);
    expect(byId.a.claimedUntil).toBeDefined();
    expect(byId.b.failed).toBe(true); // untouched — the flush never ran.

    unmount();
  });

  it('retryItem resets and sends once the claim has expired', async () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await enqueue({ ...item('a'), failed: true, retries: 3, lastStatus: 500, claimedUntil: 1_000_000 - 1 });
    nowSpy.mockRestore();

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));

    const { result, unmount } = renderHook(() => useOfflineQueue());
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    await act(async () => {
      await result.current.retryItem('a');
    });

    expect(fetchMock).toHaveBeenCalled();
    expect(await listQueued()).toEqual([]);

    unmount();
  });

  it('the shared view rebuilds when ONLY claimedUntil changes — a claim released/expired elsewhere with no other field touched', async () => {
    // Regression: snapshotSig's fingerprint omitted claimedUntil, so a claim
    // cleared by the network-error write-back (queue.ts's flushQueue, which
    // strips a stale claim without changing attempts/failed/lastStatus)
    // never rebuilt the shared view — QueuedItemRow kept showing "Sending…"
    // with Retry disabled long after the claim was actually gone.
    await enqueue({ ...item('a'), failed: true, lastStatus: 500, claimedUntil: Date.now() + 60_000 });
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    const { result, unmount } = renderHook(() => useOfflineQueue());
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(result.current.items[0].claimedUntil).toBeDefined();

    // Simulate the claim clearing elsewhere (another tab, the worker) —
    // ONLY claimedUntil changes; attempts/failed/lastStatus stay identical.
    await releaseClaim('a');

    // flush() re-reads the queue; the item is still `failed`, so flushQueue
    // skips it entirely (no network call) — this isolates the shared
    // view's rebuild-on-refresh behaviour from any send outcome.
    await act(async () => {
      await result.current.flush();
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.items[0]?.claimedUntil).toBeUndefined();

    unmount();
  });

  it('requestImmediateFlush triggers a pass even right after a flush just completed', async () => {
    await enqueue(item('a'));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const { unmount } = renderHook(() => useOfflineQueue());
    // Mount-time opportunistic flush: one pass, stopped by the network error.
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    // `lastFlushAt` was just stamped by the pass above. A plain auto-flush
    // (via pollTick) would wait out the ≥30 s gap; requestImmediateFlush
    // must not — it bypasses that gate entirely.
    await act(async () => {
      await requestImmediateFlush();
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    unmount();
  });
});

// Unit fixtures run as one authenticated owner; real session isolation is covered by the audit regressions.
vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner' }));

it('retryAll skips replaced signatures but still retries recoverable conflicts', async () => {
  const conflict = { failed: true, conflictOn409: true, lastStatus: 409 };
  await enqueue({ ...item('old'), ...conflict, kind: 'agreement-sign', lastCode: 'AGREEMENT_SIGN_REPLACED' });
  await enqueue({ ...item('start'), ...conflict, kind: 'job-start' });
  await enqueue({ ...item('submit'), ...conflict, kind: 'detailing-report', lastCode: 'SIGNATURES_MISSING' });
  const send = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 200 }));
  const { result, unmount } = renderHook(() => useOfflineQueue());
  try {
    await act(async () => { await result.current.retryAll(); });
    expect(send).toHaveBeenCalledTimes(2);
    expect(await listQueued()).toMatchObject([{ id: 'old', failed: true, lastStatus: 409 }]);
  } finally {
    unmount();
  }
});
