// @vitest-environment jsdom

/**
 * `useOfflineQueue`'s flush coordination (Module G — phase 2a re-review).
 *
 * These two behaviours only show up when a flush pass is actually in
 * flight, so they're exercised through `renderHook` rather than unit-testing
 * module-private functions directly: `flushShared`, `retryItemShared`, and
 * `retryAllShared` are not exported (only `requestImmediateFlush` is), and
 * the coalescing/backoff-bypass behaviour depends on the real async
 * interleaving between an in-flight `fetch` and a second caller.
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
  it('a retryAll issued while a flush is in flight still results in a second pass', async () => {
    await enqueue(item('a'));

    // The first fetch call (from the hook's mount-time opportunistic flush)
    // is held open so we can call retryAll() while flushing === true.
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

    // Issued while the mount flush is still in flight — must coalesce onto
    // it rather than silently no-op or get lost until the next 5 s poll.
    let retryAllResult: { sent: number; failed: number } | undefined;
    await act(async () => {
      retryAllResult = await result.current.retryAll();
    });
    expect(retryAllResult).toEqual({ sent: 0, failed: 0 });

    // Release the stalled first attempt (a network failure — flushQueue
    // stops the pass there). Its `finally` should now see the coalesced
    // request and immediately run a second pass.
    releaseFirstFetch?.();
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
