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
 * mutations are driven from a single MODULE-LEVEL store shared by every
 * mounted instance (OfflineBanner, MyStatsBar, the recoveries page, the sync
 * screen, …). Without this, each instance polled `listQueued()` on its own
 * 5 s timer and handed out a fresh `items` array every time — with several
 * instances mounted at once that's a full job-list re-render more than ten
 * times a minute for no reason. Now exactly one `listQueued()` call runs on
 * the shared timer (started when the first instance subscribes, stopped
 * when the last unsubscribes), and every subscriber reads the same cached
 * `{ items, storageError }` object via `useSyncExternalStore` — its
 * reference only changes when the queue's content actually changed (see
 * `snapshotSig`).
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { isDeadEndConflict } from '@/lib/mobile/syncRecovery';
import { currentOwnerId } from '@/lib/mobile/sessionOwner';
import { getMobileToken } from '@/lib/mobile/client';
import {
  flushQueue,
  listQueued,
  clearQueue,
  retryQueued,
  discardQueued,
  resetBackoff,
  type QueuedItem,
} from './queue';

/** Minimum gap between automatic flush attempts while items remain queued (ms). */
const AUTO_FLUSH_MIN_GAP_MS = 30_000;
/** Shared across instances: when the last flush attempt started (epoch ms). */
let lastFlushAt = 0;

/** Poll interval for the shared queue snapshot (ms). */
const POLL_MS = 5000;

/** Shape handed to every `useSyncExternalStore` subscriber. */
interface QueueView {
  items: QueuedItem[];
  storageError: boolean;
}

/** The latest known queue contents, shared by every hook instance. */
let snapshot: QueuedItem[] = [];
let snapshotOwner: string | null = null;
/** Cheap fingerprint of `snapshot` — lets `refreshShared` skip rebuilding `view` when nothing changed. */
let snapshotSig = '';
/** True when the last IndexedDB read failed — the queue's true state is unknown. */
let storageError = false;
/**
 * The object `getSnapshot` hands to React. A NEW object only when
 * `snapshot`/`storageError` actually change (see `refreshShared`) — reusing
 * the same reference otherwise is required by `useSyncExternalStore` (it
 * re-renders whenever `getSnapshot()` returns something not `Object.is`-equal
 * to the last value).
 */
let view: QueueView = { items: snapshot, storageError };
/** Stable value for SSR / a not-yet-mounted environment — never mutated. */
const SERVER_VIEW: QueueView = Object.freeze({ items: [], storageError: false });

/** Callbacks registered by mounted hook instances; invoked when `view` changes. */
const subscribers = new Set<() => void>();
/** The single shared poll timer, running only while `subscribers` is non-empty. */
let timer: number | null = null;

function notifySubscribers(): void {
  for (const callback of subscribers) callback();
}

/**
 * Re-reads the queue from IndexedDB. Only rebuilds `view` (and notifies
 * subscribers) when the content actually changed (by id + the bookkeeping
 * fields a sync screen cares about) or when `storageError` flips, so an
 * unchanged poll causes zero re-renders.
 *
 * Never throws: a failed read sets `storageError` and leaves `snapshot`
 * as-is (stale-but-known beats throwing away the last good read).
 *
 * @returns the current pending count (post-refresh, or the last known count on a failed read).
 */
async function refreshShared(): Promise<number> {
  const ownerId = currentOwnerId();
  const list = await listQueued(ownerId).catch((err: unknown) => {
    console.error('[offline queue] failed to read queue', err);
    storageError = true;
    return null;
  });

  if (ownerId !== currentOwnerId()) return 0;

  if (list === null) {
    view = { items: snapshot, storageError };
    notifySubscribers();
    return snapshot.length;
  }

  const hadError = storageError;
  storageError = false;
  const sig = list
    .map((i) => `${i.id}|${i.attempts ?? 0}|${i.failed ? 1 : 0}|${i.lastStatus ?? ''}|${i.claimedUntil ?? 0}`)
    .join(';');
  if (sig !== snapshotSig || hadError || snapshotOwner !== ownerId) {
    snapshotOwner = ownerId;
    snapshot = list;
    snapshotSig = sig;
    view = { items: snapshot, storageError };
    notifySubscribers();
  }
  return list.length;
}

/**
 * The currently in-flight flush pass, or `null` when idle. A caller that
 * needs an honest result (a deliberate, user/app-triggered retry — not just
 * an automatic poll) chains behind this instead of getting back a silent
 * `{sent:0,failed:0}` that looks like "nothing to do".
 */
let currentFlush: Promise<{ sent: number; failed: number }> | null = null;

/**
 * Runs (or joins) one flush pass.
 *
 * - With no `opts` (the poll tick, the `online` event, the mount-time
 *   opportunistic flush): if a pass is already running, returns
 *   `{sent:0,failed:0}` immediately rather than piling up passive retries —
 *   the poll will simply try again in 5 s.
 * - With `queueBehind: true` (every deliberate call — the hook's `flush`,
 *   `retryItem`, `retryAll`, `requestImmediateFlush`): if a pass is already
 *   running, waits for it to finish and then runs its OWN pass, so the
 *   caller gets a result that actually reflects its own request rather than
 *   someone else's unrelated in-flight pass.
 *
 * Never throws: every call site fires this with `void` or awaits it
 * expecting a result, never a rejection.
 */
async function flushShared(opts?: { queueBehind?: boolean }): Promise<{ sent: number; failed: number }> {
  if (currentFlush) {
    if (!opts?.queueBehind) return { sent: 0, failed: 0 };
    return currentFlush.then(() => flushShared(opts));
  }
  currentFlush = (async () => {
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
    }
  })();
  try {
    return await currentFlush;
  } finally {
    currentFlush = null;
  }
}

/**
 * Forces a flush pass right now, bypassing the ≥30 s auto-flush gate — that
 * gate lives entirely in `pollTick`, which this does not go through. Reset
 * `lastFlushAt` first so the FOLLOWING poll tick (5 s later) isn't itself
 * gated out if this pass doesn't drain everything. Also resets every id's
 * in-memory transient-failure backoff — a forced, explicit "flush now" is
 * exactly the same "the situation changed, retry immediately" signal as a
 * single item's `retryQueued`, just applied to the whole queue. Module-level
 * rather than part of `OfflineQueueState` so a non-React caller (e.g.
 * `auth.tsx`, right after a fresh login re-arms auth-rejected items) can use
 * it without mounting the hook. Chains behind any in-flight pass (see
 * `flushShared`).
 */
export function requestImmediateFlush(): Promise<{ sent: number; failed: number }> {
  lastFlushAt = 0;
  resetBackoff();
  return flushShared({ queueBehind: true });
}

/** Drops all queued items without sending. For the manual "Clear" control. */
async function clearShared(): Promise<void> {
  await clearQueue();
  await refreshShared();
}

/**
 * Clears an item's set-aside state and flushes right away. Chains behind
 * any in-flight pass (see `flushShared`) so the retry is never silently
 * lost — it always runs its own pass rather than riding along on someone
 * else's unrelated one.
 *
 * If the item is under a LIVE claim — another replayer (the worker, or a
 * live `submitOrQueue` send) is sending this EXACT record right now —
 * `retryQueued` deliberately leaves it untouched (see its doc) rather than
 * forcing a concurrent second send. This surfaces that as `{ inFlight:
 * true }` and skips the flush pass entirely, rather than running a flush
 * for the rest of the queue as a side effect of a dead retry click on one
 * in-flight item.
 */
async function retryItemShared(
  id: string,
): Promise<{ sent: number; failed: number } | { inFlight: true }> {
  const result = await retryQueued(id);
  if (result === 'in-flight') {
    await refreshShared();
    return { inFlight: true };
  }
  await refreshShared();
  return flushShared({ queueBehind: true });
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
 * the shared `snapshot` can be up to 5 s stale — so this acts on every item
 * that is ACTUALLY set aside right now, not a stale list. Retries in
 * parallel (`Promise.allSettled`, not `Promise.all`) — IndexedDB serialises
 * readwrite transactions against the same object store, and each
 * `retryQueued` call is already a single self-contained transaction, so
 * there is no concurrent-write hazard to avoid, but one item's IndexedDB
 * failure must not throw out of this function and skip the trailing
 * `resetBackoff`/`refreshShared`/`flushShared` for every other item — a
 * failed reset is logged and the rest proceed regardless. Discard-only
 * conflicts stay set aside. Also resets every
 * id's in-memory transient-failure backoff before flushing — "retry
 * everything" must mean everything, including an item that isn't `failed`
 * but is merely sitting inside a transient backoff window; without this a
 * "Retry all" tap could still silently skip such an item. Chains behind any
 * in-flight pass (see `flushShared`).
 */
async function retryAllShared(): Promise<{ sent: number; failed: number }> {
  await refreshShared();
  const stale = snapshot.filter((i) => i.failed && !isDeadEndConflict(i));
  const results = await Promise.allSettled(stale.map((i) => retryQueued(i.id)));
  for (let i = 0; i < results.length; i++) {
    const outcome = results[i];
    if (outcome.status === 'rejected') {
      console.error('[offline queue] failed to reset item', stale[i].id, outcome.reason);
    }
  }
  resetBackoff();
  await refreshShared();
  return flushShared({ queueBehind: true });
}

async function pollTick(): Promise<void> {
  const count = await refreshShared();
  // Items can be queued while the browser still reports online (dead link,
  // timeout) — no `online` event will follow, so retry pending items on a
  // slow cadence. Skip while a flush is already running.
  if (currentFlush || !navigator.onLine) return;
  if (Date.now() - lastFlushAt < AUTO_FLUSH_MIN_GAP_MS) return;
  if (count > 0) void flushShared();
}

function onSessionChange(): void {
  snapshot = [];
  snapshotSig = '';
  snapshotOwner = currentOwnerId();
  storageError = false;
  view = { items: snapshot, storageError };
  notifySubscribers();
  void refreshShared();
}

/** Registers a subscriber; starts the shared poll timer on the first one, stops it on the last unsubscribe. */
function subscribe(callback: () => void): () => void {
  subscribers.add(callback);
  if (timer === null) {
    window.addEventListener('fleetops-mobile-session', onSessionChange);
    window.addEventListener('storage', onSessionChange);
    timer = window.setInterval(() => {
      void pollTick();
    }, POLL_MS);
  }
  return () => {
    subscribers.delete(callback);
    if (subscribers.size === 0 && timer !== null) {
      window.removeEventListener('fleetops-mobile-session', onSessionChange);
      window.removeEventListener('storage', onSessionChange);
      window.clearInterval(timer);
      timer = null;
      // Release Blob handles held by the shared snapshot once nobody is
      // listening — a queued photo's blob would otherwise sit in memory for
      // the lifetime of the page even with every consumer unmounted.
      snapshot = [];
      snapshotSig = '';
      view = { items: snapshot, storageError };
    }
  };
}

function getSnapshot(): QueueView {
  return snapshotOwner === currentOwnerId() ? view : SERVER_VIEW;
}

function getServerSnapshot(): QueueView {
  return SERVER_VIEW;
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
   * Replays the queue now. Safe to call repeatedly; chains behind an
   * in-flight pass rather than returning a result that reflects someone
   * else's unrelated flush.
   */
  flush: () => Promise<{ sent: number; failed: number }>;
  /** Drops all queued items without sending. For the manual "Clear" control. */
  clear: () => Promise<void>;
  /**
   * Clears an item's set-aside state and flushes now; returns the flush
   * pass's counts, or `{ inFlight: true }` when the item is under a LIVE
   * claim (another replayer is sending it right now) — see
   * `retryItemShared`'s doc.
   */
  retryItem: (id: string) => Promise<{ sent: number; failed: number } | { inFlight: true }>;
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
  const { items, storageError: hasStorageError } = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const flush = useCallback(
    (): Promise<{ sent: number; failed: number }> => flushShared({ queueBehind: true }),
    [],
  );
  const clear = useCallback((): Promise<void> => clearShared(), []);
  const retryItem = useCallback(
    (id: string): Promise<{ sent: number; failed: number } | { inFlight: true }> => retryItemShared(id),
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

    // Kick off the initial refresh + opportunistic flush off the synchronous
    // effect body so the resulting setState never runs during render.
    queueMicrotask(() => {
      void refreshShared();
      if (navigator.onLine) void flushShared();
    });

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return {
    online,
    pending: items.length,
    failed: items.filter((i) => i.failed).length,
    items,
    storageError: hasStorageError,
    flush,
    clear,
    retryItem,
    discardItem,
    retryAll,
  };
}
