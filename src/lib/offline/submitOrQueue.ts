/**
 * Send a mobile form write now, or park it in the offline queue (Module G).
 *
 * The one place that decides "network or queue" for JSON submits, so every
 * form behaves the same on a dead link:
 *
 *  - `navigator.onLine === false`      → queue, no network attempt
 *  - fetch fails (`MobileNetworkError`) → queue   ("connected" but no data)
 *  - our timeout fires (`TimeoutError`) → queue   (link is up but useless)
 *  - HTTP 2xx with `success: true`     → `{ status: 'sent', data }` (and any
 *                                         stale queued twin with this id is
 *                                         removed)
 *  - any other HTTP status             → throws `MobileApiError` unchanged,
 *                                         so 409 "already submitted" locks and
 *                                         422 validation errors still surface.
 *
 * The queue item's `id` MUST be the payload's client id (`clientReportId`,
 * `clientClaimId`, …) — the server dedupes on it, so a replay after a
 * response that got lost on the way back is harmless (409 → dropped).
 * Re-queueing the same id overwrites the body and bumps `createdAt` (last
 * write wins, and the item moves to the tail of the flush order).
 *
 * For the duration of the live send, this also claims (`claimQueued`) any
 * queued twin with the same id — the same claim `flushQueue` and the
 * worker's Background Sync replay take — so a reconnect racing this call
 * cannot replay the stale queued body over the wire at the same time (see
 * `queue.ts`'s module doc: most endpoints tolerate a double-send via
 * dedupe/idempotency, but `/api/mobile/photos` does not go through this
 * function, so this matters here for endpoints that DO carry a scope).
 * `claimQueued` is a harmless no-op when nothing is queued for this id yet.
 * Released again in a `finally`, whatever the outcome.
 *
 * Photos are not sent through here; see `src/lib/mobile/photoUpload.ts`.
 */

import { isOfflineError, mobileRequest } from '@/lib/mobile/client';
import { enqueue, markInFlight, clearInFlight, removeQueued, claimQueued, releaseClaim } from './queue';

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
  /** Override the default request timeout (ms). `0` disables the timeout — the request can then hang instead of queueing. */
  timeoutMs?: number;
  /**
   * Stable-client-id scope (see `clientId.ts`) to clear once this item, if
   * queued, later drains from the offline queue (`flushQueue` in `queue.ts`).
   * Omit for writes whose client id is cleared entirely by the caller on
   * every outcome already (e.g. the claim form clears right after this
   * function resolves) or that don't own a client id at all (e.g. a
   * detailing draft save).
   */
  scope?: string;
}

export type SubmitOutcome<T> = { status: 'sent'; data: T } | { status: 'queued' };

/** True when the browser reports no connection. (It can also be wrong the other way — hence the error handling below.) */
function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export async function submitOrQueue<T = unknown>(input: SubmitOrQueueInput): Promise<SubmitOutcome<T>> {
  const { id, url, method = 'POST', body, kind, timeoutMs, scope } = input;

  const queueIt = async (): Promise<SubmitOutcome<T>> => {
    try {
      await enqueue({ id, url, method, kind, body, createdAt: Date.now(), ...(scope ? { scope } : {}) });
    } catch (err) {
      console.error(`[submitOrQueue] failed to queue ${kind} ${id}:`, err);
      throw err;
    }
    return { status: 'queued' };
  };

  if (isBrowserOffline()) return queueIt();

  // Mark this id in-flight for the duration of the live send so a concurrent
  // `flushQueue` pass (e.g. triggered by an `online` event mid-submit) cannot
  // replay a stale queued twin while the newer body is still on the wire.
  markInFlight(id);
  // Belt-and-braces against the WORKER's Background Sync replay, which
  // `inFlight` (in-memory, page-only) cannot see at all: claim any queued
  // twin for the duration of this live send too. No-op when nothing is
  // queued yet; a claim failure (e.g. no IndexedDB) must not block the send.
  await claimQueued(id).catch((err: unknown) => {
    console.warn(`[submitOrQueue] failed to claim queued twin for ${kind} ${id}:`, err);
  });
  try {
    const data = await mobileRequest<T>(url, { method, body, timeoutMs });
    // A prior attempt with this id may have timed out AFTER the server applied
    // it and been queued. The server now holds this newer body, so drop the
    // stale twin before a flush can replay it over the top (the /save endpoint
    // is an upsert with no dedupe). No-op when nothing is queued.
    await removeQueued(id).catch((err: unknown) => {
      // On a device with no IndexedDB at all, this "cleanup" fails on every
      // single successful submit (nothing was ever queued) — that's not an
      // error worth surfacing, just a quieter warn.
      const isNoIndexedDb = err instanceof Error && /not available/i.test(err.message);
      const log = isNoIndexedDb ? console.warn : console.error;
      log(`[submitOrQueue] stale-item cleanup failed for ${kind} ${id}:`, err);
    });
    return { status: 'sent', data };
  } catch (err) {
    if (isOfflineError(err)) return queueIt();
    throw err;
  } finally {
    clearInFlight(id);
    await releaseClaim(id).catch((err: unknown) => {
      console.warn(`[submitOrQueue] failed to release claim for ${kind} ${id}:`, err);
    });
  }
}
