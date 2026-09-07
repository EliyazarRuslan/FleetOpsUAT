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
import { clearQueue, enqueue, type QueuedItem } from './queue';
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
