/**
 * Send a mobile form write now, or park it in the offline queue (Module G).
 *
 * The one place that decides "network or queue" for JSON submits, so every
 * form behaves the same on a dead link:
 *
 *  - `navigator.onLine === false`      → queue, no network attempt
 *  - `forceQueue: true` on the input     → queue, no network attempt (ordering
 *                                         behind an already-queued predecessor)
 *  - fetch fails (`MobileNetworkError`) → queue   ("connected" but no data)
 *  - our timeout fires (`TimeoutError`) → queue   (link is up but useless)
 *  - HTTP 2xx with `success: true`     → `{ status: 'sent', data }` (and any
 *                                         stale queued twin with this id is
 *                                         removed)
 *  - a LIVE 409 with `conflictOn409`   → `{ status: 'conflict' }` instead of
 *    set on the input                    throwing — the caller (e.g. the
 *                                         voucher draft hook) reacts to this
 *                                         directly (locks the editor) rather
 *                                         than treating it as an ordinary
 *                                         error. A QUEUED item that later
 *                                         drains into a 409 gets the mirror
 *                                         treatment in `flushQueue`/the
 *                                         worker: set aside `failed`, scope
 *                                         NOT cleared — see `queue.ts`'s
 *                                         `QueuedItem.conflictOn409` doc.
 *  - any other HTTP status             → throws `MobileApiError` unchanged,
 *                                         so 409 "already submitted" locks
 *                                         (without the flag) and 422
 *                                         validation errors still surface.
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
 * The claim's TTL is derived from the ACTUAL timeout this call uses for the
 * request (`timeoutMs`, or `DEFAULT_WRITE_TIMEOUT_MS`) plus `CLAIM_GRACE_MS`
 * — not a hardcoded default — so a caller passing a shorter `timeoutMs`
 * doesn't hold the claim needlessly long, and a longer one doesn't have the
 * claim expire out from under a still-in-flight request.
 *
 * The claimed stamp is threaded into both the success-path `removeQueued`
 * and the `finally`'s `releaseClaim`, rather than releasing/removing by id
 * alone: if THIS call's own claim expires mid-flight (a very slow request)
 * and another replayer re-claims the item before this call finishes, an
 * unguarded release/remove would strip or delete THEIR live claim/record,
 * not this call's now-stale one — see `queue.ts`'s module doc.
 *
 * Photos are not sent through here; see `src/lib/mobile/photoUpload.ts`.
 */

import { ownerFromToken } from '@/lib/mobile/sessionOwner';
import { getMobileToken, DEFAULT_WRITE_TIMEOUT_MS, MobileApiError, isOfflineError, mobileRequest } from '@/lib/mobile/client';
import {
  enqueue,
  markInFlight,
  clearInFlight,
  removeQueued,
  claimQueued,
  releaseClaim,
  CLAIM_GRACE_MS,
} from './queue';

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
  /**
   * Opts this write into optimistic-concurrency 409 semantics — see
   * `queue.ts`'s `QueuedItem.conflictOn409` doc for the full rationale.
   * A LIVE 409 with this set resolves to `{ status: 'conflict' }` instead
   * of throwing; a QUEUED item that later drains into a 409 is set aside
   * `failed` by `flushQueue`/the worker rather than treated as dedupe.
   */
  conflictOn409?: boolean;
  /**
   * Park the item WITHOUT attempting a live send, regardless of
   * `navigator.onLine`. For a write that must stay ordered behind an
   * earlier write that was itself just queued (e.g. Start behind a queued
   * Check-in — `jobStart.ts`): sending it live now would land it on the
   * server BEFORE its predecessor replays. `flushQueue` attempts queued
   * items in `createdAt` order and a network failure halts the whole
   * replay pass, so the predecessor is always attempted first on every
   * pass. A predecessor skipped for a reason OTHER than a network failure
   * — claimed by another replayer, still inside its backoff window, or set
   * aside `failed` from an earlier conflict — does NOT hold this item
   * back; `flushQueue` simply moves on. Callers relying on `forceQueue`
   * for ordering must tolerate that rarer case (see `jobStart.ts` for the
   * accepted effect on its own pair).
   */
  forceQueue?: boolean;
  /** Queue id of a predecessor this item must replay after — see `QueuedItem.waitsFor`. */
  waitsFor?: string;
  /** Queued replay may adopt a 409 ID_CONFLICT's `existingId` once — see `QueuedItem.adoptExistingIdOnce`. */
  adoptExistingIdOnce?: boolean;
  /** Display-only voucher template for the sync screen — see `QueuedItem.voucherType`. Never sent. */
  voucherType?: string;
  /** Re-queueing this id keeps its original place in the replay order instead of moving to the tail — see `QueuedItem.keepPosition`. */
  keepPosition?: boolean;
}

/**
 * `'conflict'` is only ever actually returned when the caller opted in with
 * `conflictOn409: true` — but it is a real runtime possibility on THIS
 * function's return type regardless of input, deliberately NOT split out
 * via an overload: an overloaded signature broke `vi.mocked(submitOrQueue)`
 * for every consumer's tests (TypeScript resolves a mock against only the
 * LAST overload). Every caller narrows explicitly (`status === 'queued'`
 * / `'conflict'` / falls through to `'sent'`); a caller that never sets the
 * flag still narrows out `'conflict'` before touching `.data` — see
 * `useBreakdownReport.ts` / the detailing page for the "unreachable but
 * must type-check" pattern.
 */
export type SubmitOutcome<T> =
  | { status: 'sent'; data: T }
  | { status: 'queued' }
  /** `code` = the 409 envelope's code (e.g. SECTION_LOCKED vs VOUCHER_LOCKED), when sent. */
  | { status: 'conflict'; code?: string; existingId?: string; /** The server's own words, sent with `code`. */ message?: string };

/** True when the browser reports no connection. (It can also be wrong the other way — hence the error handling below.) */
function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export async function submitOrQueue<T = unknown>(input: SubmitOrQueueInput): Promise<SubmitOutcome<T>> {
  const token = getMobileToken();
  const ownerId = ownerFromToken(token);
  const { id, url, method = 'POST', body, kind, timeoutMs, scope, conflictOn409, forceQueue, waitsFor, adoptExistingIdOnce, keepPosition, voucherType } = input;

  const queueIt = async (): Promise<SubmitOutcome<T>> => {
    try {
      await enqueue({
        id,
        ownerId,
        url,
        method,
        kind,
        body,
        createdAt: Date.now(),
        ...(scope ? { scope } : {}),
        ...(conflictOn409 ? { conflictOn409: true } : {}),
        ...(waitsFor ? { waitsFor } : {}),
        ...(adoptExistingIdOnce ? { adoptExistingIdOnce: true } : {}),
        ...(keepPosition ? { keepPosition: true } : {}),
        ...(voucherType ? { voucherType } : {}),
      });
    } catch (err) {
      console.error(`[submitOrQueue] failed to queue ${kind} ${id}:`, err);
      throw err;
    }
    return { status: 'queued' };
  };

  if (forceQueue || isBrowserOffline()) return queueIt();

  // Mark this id in-flight for the duration of the live send so a concurrent
  // `flushQueue` pass (e.g. triggered by an `online` event mid-submit) cannot
  // replay a stale queued twin while the newer body is still on the wire.
  markInFlight(id);
  // Belt-and-braces against the WORKER's Background Sync replay, which
  // `inFlight` (in-memory, page-only) cannot see at all: claim any queued
  // twin for the duration of this live send too. No-op when nothing is
  // queued yet; a claim failure (e.g. no IndexedDB) must not block the send.
  // (If THIS call is itself killed mid-send — tab closed — the claim just
  // sits until its stamp naturally expires; a bounded delay, not a bug.)
  //
  // TTL tracks the ACTUAL request timeout, not a hardcoded default —
  // `timeoutMs: 0` disables the client-side timeout for the request itself,
  // but a claim still cannot be held indefinitely, so that case falls back
  // to the default write timeout for the claim's TTL only.
  const requestTimeoutMs = timeoutMs === 0 ? DEFAULT_WRITE_TIMEOUT_MS : (timeoutMs ?? DEFAULT_WRITE_TIMEOUT_MS);
  const claimed = await claimQueued(id, requestTimeoutMs + CLAIM_GRACE_MS, ownerId).catch((err: unknown) => {
    console.warn(`[submitOrQueue] failed to claim queued twin for ${kind} ${id}:`, err);
    return null;
  });
  try {
    if (getMobileToken() !== token) return queueIt();
    const data = await mobileRequest<T>(url, { method, body, timeoutMs });
    // A prior attempt with this id may have timed out AFTER the server applied
    // it and been queued. The server now holds this newer body, so drop the
    // stale twin before a flush can replay it over the top (the /save endpoint
    // is an upsert with no dedupe). No-op when nothing is queued. The claimed
    // stamp (undefined if nothing was claimed) guards against removing a
    // record this call no longer owns — see the module doc.
    await removeQueued(id, claimed?.claimedUntil, ownerId).catch((err: unknown) => {
      // On a device with no IndexedDB at all, this "cleanup" fails on every
      // single successful submit (nothing was ever queued) — that's not an
      // error worth surfacing, just a quieter warn.
      const isNoIndexedDb = err instanceof Error && /not available/i.test(err.message);
      const log = isNoIndexedDb ? console.warn : console.error;
      log(`[submitOrQueue] stale-item cleanup failed for ${kind} ${id}:`, err);
    });
    return { status: 'sent', data };
  } catch (err) {
    // A 409 with `conflictOn409` set means someone else changed the record
    // first — a distinguishable outcome the caller reacts to directly
    // (e.g. the voucher draft hook locks the editor), not an error to
    // surface generically. Without the flag, 409 keeps its ordinary
    // meaning and is rethrown unchanged below.
    if (conflictOn409 && err instanceof MobileApiError && err.status === 409) {
      return {
        status: 'conflict',
        ...(err.code ? { code: err.code, message: err.message } : {}),
        ...(err.existingId ? { existingId: err.existingId } : {}),
      };
    }
    if (isOfflineError(err)) return queueIt();
    throw err;
  } finally {
    clearInFlight(id);
    await releaseClaim(id, claimed?.claimedUntil, ownerId).catch((err: unknown) => {
      console.warn(`[submitOrQueue] failed to release claim for ${kind} ${id}:`, err);
    });
  }
}
