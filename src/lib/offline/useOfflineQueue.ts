'use client';

/**
 * React hook over the offline queue (Module G — generic infra).
 *
 * Tracks `navigator.onLine`, listens for the browser `online`/`offline`
 * events, and auto-flushes when connectivity returns and, while items remain
 * queued, retries every ≥30 s. Exposes a live `pending` count, the `failed`
 * (set-aside) count, the full `items` list (for a sync screen or per-job
 * markers), a manual `flush()` for forms to call right after they
 * `enqueue()` a new item, per-item `retryItem`/`discardItem` for a human to
 * act on a set-aside item, and `retryAll` for "retry everything" (needed
 * because `flush` alone skips set-aside items). Also exports
 * `requestImmediateFlush` — a module-level function (not part of the hook)
 * for non-React callers such as `auth.tsx` to force a pass right after a
 * fresh login re-arms auth-rejected items.
 *
 * All the IndexedDB reads, the poll timer, and the flush/clear/retry/discard
 * mutations are driven from a single MODULE-LEVEL snapshot shared by every
 * mounted instance (OfflineBanner, MyStatsBar, the recoveries page, the sync
 * screen, …). Without this, each instance polled `listQueued()` on its own
 * 5 s timer and handed out a fresh `items` array every time — with several
 * instances mounted at once that's a full job-list re-render more than
 * ten times a minute for no reason. Now exactly one `listQueued()` call runs
 * on the shared timer (started when the first instance subscribes, stopped
 * when the last unmounts), and a subscriber's `items` reference only changes
 * when the queue's content actually changed (see `snapshotSig`).
 */

import { useCallback, useEffect, useState } from 'react';
import { getMobileToken } from '@/lib/mobile/client';
import {
  flushQueue,
  listQueued,
  clearQueue,
  retryQueued,
  discardQueued,
  type QueuedItem,
} from './queue';

// Shared across every mounted instance of this hook so one reconnect
// triggers one flush pass instead of up to N concurrent ones racing the
// same IndexedDB queue.
let flushing = false;
/**
 * True when something asked for a flush while one was already running (a
 * second `flush()`/`retryItem`/`retryAll`, or the poll tick). The in-flight
 * pass's `finally` checks this and immediately runs another pass rather than
 * making the request wait for the next 5 s poll — see `flushShared`.
 */
let flushRequested = false;

/** Minimum gap between automatic flush attempts while items remain queued (ms). */
const AUTO_FLUSH_MIN_GAP_MS = 30_000;
/** Shared across instances: when the last flush attempt started (epoch ms). */
let lastFlushAt = 0;

/** Poll interval for the shared queue snapshot (ms). */
const POLL_MS = 5000;

/** The latest known queue contents, shared by every hook instance. */
let snapshot: QueuedItem[] = [];
/** Cheap fingerprint of `snapshot` — lets `refreshShared` skip notifying subscribers when nothing changed. */
let snapshotSig = '';
/** True when the last IndexedDB read failed — the queue's true state is unknown. */
let storageError = false;
/** Callbacks registered by mounted hook instances; invoked when `snapshot`/`storageError` change. */
const subscribers = new Set<() => void>();
/** The single shared poll timer, running only while `subscribers` is non-empty. */
let timer: number | null = null;

function notifySubscribers(): void {
  for (const callback of subscribers) callback();
}

/**
 * Re-reads the queue from IndexedDB into the shared `snapshot`. Only
 * notifies subscribers when the content actually changed (by id + the
 * bookkeeping fields a sync screen cares about) or when `storageError`
 * flips, so an unchanged poll causes zero re-renders.
 *
 * Never throws: a failed read sets `storageError` and leaves `snapshot`
 * as-is (stale-but-known beats throwing away the last good read).
 *
 * @returns the current pending count (post-refresh, or the last known count on a failed read).
 */
async function refreshShared(): Promise<number> {
  const list = await listQueued().catch((err: unknown) => {
    console.error('[offline queue] failed to read queue', err);
    storageError = true;
    return null;
  });

  if (list === null) {
    notifySubscribers();
    return snapshot.length;
  }

  const hadError = storageError;
  storageError = false;
  const sig = list
    .map((i) => `${i.id}|${i.attempts ?? 0}|${i.failed ? 1 : 0}|${i.lastStatus ?? ''}`)
    .join(';');
  if (sig !== snapshotSig || hadError) {
    snapshot = list;
    snapshotSig = sig;
    notifySubscribers();
  }
  return list.length;
}

// Never throws: every call site (`online` handler, the poll timer, the
// mount microtask) fires this with `void`, so an unhandled rejection here
// would surface as an unhandled-rejection console error with no recovery.
// Catching once here — rather than at every call site — keeps that
// guarantee in one place.
async function flushShared(): Promise<{ sent: number; failed: number }> {
  if (flushing) {
    // A pass is already running — coalesce onto it instead of returning a
    // silent no-op that the caller might mistake for "nothing to do".
    // Resetting `lastFlushAt` here would not help: the in-flight pass's own
    // `finally` re-stamps it to "now" when it completes regardless, so the
    // next poll tick would still see a fresh timestamp and wait out the full
    // ≥30 s gap. Requesting a follow-up pass directly is the only way to
    // guarantee the caller's intent isn't lost.
    flushRequested = true;
    return { sent: 0, failed: 0 };
  }
  flushing = true;
  lastFlushAt = Date.now();
  try {
    const result = await flushQueue(getMobileToken);
    await refreshShared();
    return result;
  } catch (err) {
    console.error('[offline queue] flush failed:', err);
    return { sent: 0, failed: 0 };
  } finally {
    // Stamp again after the pass (which may have taken a while) so a slow
    // flush still guarantees a true ≥30 s gap before the next auto-attempt.
    lastFlushAt = Date.now();
    flushing = false;
    if (flushRequested) {
      flushRequested = false;
      void flushShared();
    }
  }
}

/**
 * Forces a flush pass right now, bypassing the ≥30 s auto-flush gate — that
 * gate lives entirely in `pollTick`, which this does not go through. Reset
 * `lastFlushAt` first so the FOLLOWING poll tick (5 s later) isn't itself
 * gated out if this pass doesn't drain everything. Module-level rather than
 * part of `OfflineQueueState` so a non-React caller (e.g. `auth.tsx`, right
 * after a fresh login re-arms auth-rejected items) can use it without
 * mounting the hook.
 */
export function requestImmediateFlush(): Promise<{ sent: number; failed: number }> {
  lastFlushAt = 0;
  return flushShared();
}

/** Drops all queued items without sending. For the manual "Clear" control. */
async function clearShared(): Promise<void> {
  await clearQueue();
  await refreshShared();
}

/**
 * Clears an item's set-aside state and flushes right away. If a flush pass
 * is already running, this coalesces onto it (see `flushShared`) — the
 * in-flight pass's `finally` runs a fresh pass the instant it completes,
 * so the retry is never silently lost waiting for the next poll.
 */
async function retryItemShared(id: string): Promise<{ sent: number; failed: number }> {
  await retryQueued(id);
  await refreshShared();
  return flushShared();
}

/** Drops one item without sending it (the runner chose to discard). */
async function discardItemShared(id: string): Promise<void> {
  await discardQueued(id);
  await refreshShared();
}

/**
 * Clears set-aside state on every item, then flushes — what a runner means
 * by "retry everything". `flushQueue` itself skips `failed: true` items, so
 * a plain `flush()` is a no-op once every item has been set aside; this is
 * the "Retry all" button's actual escape hatch. Re-reads the queue first —
 * the shared `snapshot` can be up to 5 s stale — so this acts on every
 * item that is ACTUALLY set aside right now, not a stale list. Retries
 * sequentially (not `Promise.all`) to avoid concurrent writes to the same
 * IndexedDB store. If a flush pass is already running, the trailing
 * `flushShared()` call coalesces onto it (see `flushShared`) instead of
 * waiting for the next poll.
 */
async function retryAllShared(): Promise<{ sent: number; failed: number }> {
  await refreshShared();
  const stale = snapshot.filter((i) => i.failed);
  for (const i of stale) {
    await retryQueued(i.id);
  }
  await refreshShared();
  return flushShared();
}

async function pollTick(): Promise<void> {
  const count = await refreshShared();
  // Items can be queued while the browser still reports online (dead link,
  // timeout) — no `online` event will follow, so retry pending items on a
  // slow cadence. Skip while a flush is already running.
  if (flushing || !navigator.onLine) return;
  if (Date.now() - lastFlushAt < AUTO_FLUSH_MIN_GAP_MS) return;
  if (count > 0) void flushShared();
}

/** Registers a subscriber; starts the shared poll timer on the first one, stops it on the last unsubscribe. */
function subscribe(callback: () => void): () => void {
  subscribers.add(callback);
  if (timer === null) {
    timer = window.setInterval(() => {
      void pollTick();
    }, POLL_MS);
  }
  return () => {
    subscribers.delete(callback);
    if (subscribers.size === 0 && timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  };
}

export interface OfflineQueueState {
  /** Whether the browser currently reports an online connection. */
  online: boolean;
  /** Number of items waiting in the queue. */
  pending: number;
  /** Items set aside after exhausting their retries — need a human. */
  failed: number;
  /** Full queue, oldest first, for the sync screen and per-job markers. */
  items: QueuedItem[];
  /** True when the last read of the queue failed — the queue's true state is unknown. */
  storageError: boolean;
  /**
   * Replays the queue now. Safe to call repeatedly; returns the counts from
   * the pass (or zeros while a flush is already running).
   */
  flush: () => Promise<{ sent: number; failed: number }>;
  /** Drops all queued items without sending. For the manual "Clear" control. */
  clear: () => Promise<void>;
  /** Clears an item's set-aside state and flushes now; returns the flush pass's counts. */
  retryItem: (id: string) => Promise<{ sent: number; failed: number }>;
  /** Drops an item without sending. */
  discardItem: (id: string) => Promise<void>;
  /** Clears set-aside state on every item, then flushes — what a runner means by "retry everything". */
  retryAll: () => Promise<{ sent: number; failed: number }>;
}

export function useOfflineQueue(): OfflineQueueState {
  // Lazy init from the live navigator state; defaults to online during SSR.
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  // Mirrors the shared snapshot/storageError; only re-set when they actually
  // change (see `refreshShared`), so `items`' identity is stable across
  // no-op polls.
  const [view, setView] = useState(() => ({ items: snapshot, hasStorageError: storageError }));

  const handleSharedUpdate = useCallback(() => {
    setView({ items: snapshot, hasStorageError: storageError });
  }, []);

  const flush = useCallback((): Promise<{ sent: number; failed: number }> => flushShared(), []);
  const clear = useCallback((): Promise<void> => clearShared(), []);
  const retryItem = useCallback(
    (id: string): Promise<{ sent: number; failed: number }> => retryItemShared(id),
    [],
  );
  const discardItem = useCallback((id: string): Promise<void> => discardItemShared(id), []);
  const retryAll = useCallback((): Promise<{ sent: number; failed: number }> => retryAllShared(), []);

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      void flushShared();
    };
    const handleOffline = () => setOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const unsubscribe = subscribe(handleSharedUpdate);

    // Kick off the initial refresh + opportunistic flush off the synchronous
    // effect body so the resulting setState never runs during render.
    queueMicrotask(() => {
      void refreshShared();
      if (navigator.onLine) void flushShared();
    });

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsubscribe();
    };
  }, [handleSharedUpdate]);

  return {
    online,
    pending: view.items.length,
    failed: view.items.filter((i) => i.failed).length,
    items: view.items,
    storageError: view.hasStorageError,
    flush,
    clear,
    retryItem,
    discardItem,
    retryAll,
  };
}
