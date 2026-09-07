'use client';

/**
 * React hook over the offline queue (Module G — generic infra).
 *
 * Tracks `navigator.onLine`, listens for the browser `online`/`offline`
 * events, and auto-flushes when connectivity returns and, while items remain
 * queued, retries every ≥30 s. Exposes a live `pending` count, the `failed`
 * (set-aside) count, the full `items` list (for a sync screen or per-job
 * markers), a manual `flush()` for forms to call right after they
 * `enqueue()` a new item, and per-item `retryItem`/`discardItem` for a human
 * to act on a set-aside item.
 */

import { useCallback, useEffect, useState } from 'react';
import { getMobileToken } from '@/lib/mobile/client';
import { flushQueue, listQueued, clearQueue, retryQueued, discardQueued, type QueuedItem } from './queue';

// Shared across every mounted instance of this hook (OfflineBanner,
// MyStatsBar, the recoveries page, …) so one reconnect triggers one flush
// pass instead of up to N concurrent ones racing the same IndexedDB queue.
let flushing = false;

/** Minimum gap between automatic flush attempts while items remain queued (ms). */
const AUTO_FLUSH_MIN_GAP_MS = 30_000;
/** Shared across instances: when the last flush attempt started (epoch ms). */
let lastFlushAt = 0;

export interface OfflineQueueState {
  /** Whether the browser currently reports an online connection. */
  online: boolean;
  /** Number of items waiting in the queue. */
  pending: number;
  /** Items set aside after exhausting their retries — need a human. */
  failed: number;
  /** Full queue, oldest first, for the sync screen and per-job markers. */
  items: QueuedItem[];
  /**
   * Replays the queue now. Safe to call repeatedly; returns the counts from
   * the pass (or zeros while a flush is already running).
   */
  flush: () => Promise<{ sent: number; failed: number }>;
  /** Drops all queued items without sending. For the manual "Clear" control. */
  clear: () => Promise<void>;
  /** Clear an item's set-aside state and flush now. */
  retryItem: (id: string) => Promise<void>;
  /** Drop an item without sending. */
  discardItem: (id: string) => Promise<void>;
}

/** Poll interval for the pending count (ms). Cheap IndexedDB `count()`. */
const POLL_MS = 5000;

export function useOfflineQueue(): OfflineQueueState {
  // Lazy init from the live navigator state; defaults to online during SSR.
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(0);
  const [items, setItems] = useState<QueuedItem[]>([]);

  /** Refreshes `items`/`pending`/`failed` from IndexedDB. Returns the new pending count. */
  const refresh = useCallback(async (): Promise<number> => {
    const list = await listQueued().catch(() => [] as QueuedItem[]);
    setItems(list);
    setPending(list.length);
    setFailed(list.filter((i) => i.failed).length);
    return list.length;
  }, []);

  // Never throws: every call site (`online` handler, the poll timer, the
  // mount microtask) fires this with `void`, so an unhandled rejection here
  // would surface as an unhandled-rejection console error with no recovery.
  // Catching once here — rather than at every call site — keeps that
  // guarantee in one place.
  const flush = useCallback(async (): Promise<{ sent: number; failed: number }> => {
    if (flushing) return { sent: 0, failed: 0 };
    flushing = true;
    lastFlushAt = Date.now();
    try {
      const result = await flushQueue(getMobileToken);
      await refresh();
      return result;
    } catch (err) {
      console.error('[offline queue] flush failed:', err);
      return { sent: 0, failed: 0 };
    } finally {
      // Stamp again after the pass (which may have taken a while) so a slow
      // flush still guarantees a true ≥30 s gap before the next auto-attempt.
      lastFlushAt = Date.now();
      flushing = false;
    }
  }, [refresh]);

  const clear = useCallback(async (): Promise<void> => {
    await clearQueue();
    await refresh();
  }, [refresh]);

  const retryItem = useCallback(
    async (id: string): Promise<void> => {
      await retryQueued(id);
      await flush();
    },
    [flush],
  );

  const discardItem = useCallback(
    async (id: string): Promise<void> => {
      await discardQueued(id);
      await refresh();
    },
    [refresh],
  );

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      void flush();
    };
    const handleOffline = () => setOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Poll the count so enqueues from other components/tabs reflect here.
    const timer = window.setInterval(() => {
      void (async () => {
        const count = await refresh();
        // Items can be queued while the browser still reports online (dead
        // link, timeout) — no `online` event will follow, so retry pending
        // items on a slow cadence. Skip while a flush is already running.
        if (flushing || !navigator.onLine) return;
        if (Date.now() - lastFlushAt < AUTO_FLUSH_MIN_GAP_MS) return;
        if (count > 0) void flush();
      })();
    }, POLL_MS);

    // Kick off the initial count + opportunistic flush off the synchronous
    // effect body so the resulting setState never runs during render.
    queueMicrotask(() => {
      void refresh();
      if (navigator.onLine) void flush();
    });

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.clearInterval(timer);
    };
  }, [flush, refresh]);

  return { online, pending, failed, items, flush, clear, retryItem, discardItem };
}
