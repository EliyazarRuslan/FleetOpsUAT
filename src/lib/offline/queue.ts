/**
 * Offline submission queue (Module G — generic infra).
 *
 * IndexedDB-backed FIFO queue that lets mobile field staff stage write
 * requests (form payloads + photo Blobs) while offline and replay them when
 * the connection returns. IndexedDB stores `File`/`Blob` natively via the
 * structured-clone algorithm, so photo bodies survive a page reload.
 *
 * Three things can replay this queue: the page's own `flushQueue` (the 30 s
 * auto-flush and the manual "Sync now" button — see `useOfflineQueue.ts`),
 * and the service worker's Background Sync replay (`public/sw-replay.js`).
 * EVERY write endpoint dedupes on a stable client id (`clientReportId`,
 * `clientClaimId`, `clientPhotoId`, …) or is an idempotent upsert, so a
 * replay of a write the server already applied is absorbed server-side.
 * `/api/mobile/photos` was the last exception until phase 2c: it now derives
 * the stored filename from the photo's `clientPhotoId` and guards every
 * insert on the resulting url, so a replay overwrites the same bytes and adds
 * no second row.
 *
 * That dedupe is a backstop for a SEQUENTIAL replay, not a licence to
 * double-send: the guards are `WHERE NOT EXISTS` / find-then-create, which two
 * simultaneous requests can both pass. Every item therefore still carries a
 * persisted `claimedUntil` stamp (see {@link claimQueued}): whichever
 * replayer claims an item first is the only one allowed to send it until the
 * claim expires, so page and worker can never both have the same item in
 * flight at once. A queued twin also gets claimed by `submitOrQueue` for the
 * duration of a live send, for the same reason.
 *
 * This module intentionally has NO React dependency — see `useOfflineQueue.ts`
 * for the hook layer and the wiring used by forms.
 *
 * Invariant: set-aside items (`failed: true`) are skipped entirely by
 * {@link flushQueue}. The only ways back are `retryQueued` (one item),
 * `retryAll` (every set-aside item — see `useOfflineQueue.ts`), and
 * `retryAuthRejected` (every item last rejected for an auth reason, run
 * after a fresh login).
 *
 * On a successful drain, `flushQueue` also clears the item's stable
 * client-id scope (see `clientId.ts`) — an app-level concept this generic
 * queue module otherwise knows nothing about, but the drain is the only
 * place that actually knows a write reached the server, so it's deliberately
 * done here rather than left to a caller who can't observe that moment. The
 * worker replayer does the equivalent for its own drains by appending the
 * scope to a `fleetops_drained_scopes` list it cannot act on directly (no
 * `clientId.ts` access from a worker) — see `src/lib/mobile/auth.tsx`'s
 * mount-time sweep.
 *
 * A claim alone is not enough: every write-back that actually mutates or
 * deletes a record (`removeQueued`'s `expectedClaimedUntil`, and every
 * `updateQueued` `fn` used by a replayer) also verifies the record it is
 * about to touch is STILL the one it claimed — same `claimedUntil` stamp —
 * before writing. Without this, existence-by-id alone is not enough: a
 * runner can DISCARD a claimed item from `/m/sync` (`discardQueued`) and
 * resubmit the same form, which reuses the SAME stable client id (still
 * cached in localStorage) and enqueues a brand-new, unrelated record under
 * that same id — a slow in-flight replay of the just-discarded item would
 * otherwise delete or mutate that fresh resubmission when its own response
 * finally arrives. `discardQueued` closes the common path to this by
 * clearing the scope BEFORE deleting (so a resubmit mints a genuinely new
 * id), and the stamp check on every write-back closes the rest.
 *
 * A claim is held for the request timeout it protects PLUS
 * {@link CLAIM_GRACE_MS} — margin so the write-back that records the
 * outcome always has time to land before the claim could naturally expire
 * and be re-taken by someone else. This does not close every race: if the
 * request is aborted client-side (the `fetch` throws, or the tab/worker is
 * killed) at the exact moment the server actually applied it, nobody
 * learns the write succeeded and the item is kept for a later replay. The
 * server-side dedupe absorbs that replay for every endpoint carrying a
 * client id — `/api/mobile/photos` included, via `clientPhotoId`. The only
 * residual is a photo queued WITHOUT one, by an app version older than
 * phase 2c: it has nothing to dedupe on and would land twice.
 * A replayer killed mid-send otherwise just leaves the item
 * claimed until the stamp expires (up to ~55 s on the page, ~40 s in the
 * worker) — a bounded delay, not a bug.
 */

import { currentOwnerId, ownerFromToken } from '@/lib/mobile/sessionOwner';
import { DEFAULT_WRITE_TIMEOUT_MS } from '@/lib/mobile/client';
import { requestBackgroundSync } from './backgroundSync';
import { clearStableClientId } from './clientId';
import { classify409, needsQueueFor409, read409Body, stalledPendingMessage } from './conflict409';
import { mileageRejectionFromText, mileageRejectionNotice, type MileageRejection } from '@/lib/mobile/mileageRejection';

export { SECTION_LOCKED_QUEUE_MESSAGE } from './conflict409';

const DB_NAME = 'fleetops-offline';
const DB_VERSION = 1;
const STORE = 'queue';

/**
 * Extra headroom (ms) a claim outlives the request timeout it protects —
 * see the module doc's "A claim is held for..." paragraph. Kept as its own
 * named constant (rather than folded silently into a default parameter)
 * so `public/sw-replay.js`'s duplicate of this value stays easy to find
 * and keep in step.
 */
export const CLAIM_GRACE_MS = 10_000;

/**
 * A single queued write. `body` is `unknown` so callers can stash JSON
 * payloads, `FormData`, or a `Blob` (e.g. a captured photo) — the replay logic
 * branches on the runtime type.
 */
export interface QueuedItem {
  /** Missing on legacy records: retained, but never attributed to a new session. */
  ownerId?: string | null;
  /** Stable client-generated id (also used by the server to dedupe). */
  id: string;
  /** Absolute or relative endpoint to replay against. */
  url: string;
  /** HTTP method, e.g. `POST` / `PUT` / `PATCH`. */
  method: string;
  /** Extra headers merged onto the bearer auth header at replay time. */
  headers?: Record<string, string>;
  /**
   * Request body. Supported shapes:
   *  - a JSON-serialisable object/array (sent as `application/json`)
   *  - a `Blob`/`File` (sent raw, content-type from the blob)
   *  - `FormData` (sent as-is; useful for multipart photo uploads)
   *  - a `{ blob, fileName, fields }` envelope that is reassembled into
   *    `FormData` at replay time (preferred for photo uploads).
   */
  body: unknown;
  /** Logical kind, e.g. `inspection-photo`, `breakdown-report`. For UI/debug. */
  kind: string;
  /** Epoch millis the item was enqueued. */
  createdAt: number;
  /**
   * Count of failed replay attempts that returned a permanent client-error
   * response (see {@link isPermanentRejection}). After
   * {@link MAX_RETRIES} the item is set aside (`failed: true`) and no longer
   * retried. Absent on freshly enqueued items.
   */
  retries?: number;
  /**
   * Set once an item has exhausted its retries. Such items stay listable (so
   * the UI can surface them) but are skipped by {@link flushQueue}.
   */
  failed?: boolean;
  /** Total replay attempts so far (any outcome). */
  attempts?: number;
  /** HTTP status of the last attempt, or 0 for a network error / timeout. */
  lastStatus?: number;
  /** Short server error text or 'network' — for the sync screen. */
  lastError?: string;
  /** Epoch millis of the last attempt. */
  lastAttemptAt?: number;
  /**
   * Stable-client-id scope (see `clientId.ts`) to clear once this item has
   * actually reached the server (`clearStableClientId`, run from
   * {@link flushQueue} on a 2xx/409 drain). Set on report/claim items, NOT on
   * detailing draft saves — a drained save does not mean the report itself
   * was filed, so the report's client id must stay live.
   */
  scope?: string;
  /**
   * Epoch millis until which some replayer (this page's `flushQueue`, a
   * concurrent `submitOrQueue` live send, or the worker's Background Sync
   * replay) has exclusive rights to send this item — see {@link claimQueued}.
   * Always cleared again (via {@link updateQueued}'s `withoutClaim`-style
   * write-back) once that replayer has recorded the outcome, so it should
   * only ever be observed transiently, mid-attempt. Absent on a freshly
   * enqueued item.
   */
  claimedUntil?: number;
  /**
   * When true, a 409 on THIS item means "someone else changed the record
   * first" (an optimistic-concurrency conflict — e.g. a voucher draft the
   * server no longer considers DRAFT), not the usual "already applied,
   * safe to drop" dedupe. `flushQueue` (and the worker's mirror in
   * `public/sw-replay.js`) then treats a 409 as a PERMANENT rejection: the
   * item is set aside `failed: true` with `lastStatus: 409` so it surfaces
   * on `/m/sync` for a human to look at, and — critically — its stable
   * client-id scope is NOT cleared, because the write did not land the way
   * the caller intended. Absent (or `false`), a 409 keeps today's meaning.
   */
  conflictOn409?: boolean;
  /**
   * Id of a queued predecessor this item must replay after (e.g. Start
   * behind an Early Job Depart). While that predecessor is still queued and
   * not set aside — including inside its transient backoff — this item is
   * skipped, so a 5xx on the predecessor cannot let this one overtake it.
   * Mirrored in `public/sw-replay.js`.
   */
  waitsFor?: string;
  /**
   * Opt-in: when this id is enqueued again while a record with it is still
   * queued, the record keeps its ORIGINAL `createdAt` (new body, same place in
   * the replay order) instead of moving to the tail. For a write that signs
   * queue ahead of it must not overtake — the voucher draft: a later edit
   * must not push the draft behind a queued sign that needs its answers.
   * Replay order is `createdAt`, so the worker (`public/sw-replay.js`) needs no
   * mirror.
   */
  keepPosition?: boolean;
  /**
   * Transient (5xx / 429) replay outcomes, counted on EVERY such attempt —
   * unlike `attempts`, which skips a byte-identical repeat. Lets a waiting
   * successor give up on a predecessor stuck behind a long 5xx (see
   * {@link predecessorBlocks}).
   */
  transientTries?: number;
  /**
   * A 409 `ID_CONFLICT` carrying `existingId` (the server already holds this
   * record under another client id — e.g. a vehicle condition created on a
   * second device) rewrites `body.id` to that id ONCE and retries; the flag
   * is cleared, so a second conflict is set aside like any conflictOn409.
   * Mirrored in `public/sw-replay.js`.
   */
  adoptExistingIdOnce?: boolean;
  /**
   * Epoch millis of the first 409 SIGNATURE_PENDING this item got. The item
   * is set aside once its predecessor is set aside or this is 24 h old —
   * see `stalledPendingMessage` (conflict409.ts). Cleared by a retry.
   */
  pendingSince?: number;
  /**
   * Set (with `failed: true`) when the server refused the body for a reason
   * only the CCR can fix — today a recovery-lane Current Mileage below the
   * last servicing mileage (400 `MILEAGE_BELOW_SERVICE`). The item is set
   * aside on that FIRST refusal (resending the same body can only fail the
   * same way) and kept, so the detailing form can restore its values and
   * flag the field. Cleared by {@link retryQueued}, or replaced when the
   * corrected form is re-queued under the same id. Mirrored in
   * `public/sw-replay.js`.
   */
  needsAttention?: MileageRejection;
  /**
   * Display only, never sent: the voucher template of a queued voucher write,
   * so the sync screen can name it (a pre-open issue reads "Issue Pre-Open
   * Check"). Set only on a pre-open generate with the pre-open flag on;
   * absent everywhere else.
   */
  voucherType?: string;
  /**
   * The 409 envelope `code` an item was set aside with (a `conflictOn409`
   * conflict), e.g. SIGNATURES_MISSING. Lets /m/sync tell a conflict the CCR
   * can fix and retry (sign the voucher) from a dead end. Cleared by
   * {@link retryQueued}. Mirrored in `public/sw-replay.js`.
   */
  lastCode?: string;
}

/** A predecessor that failed this many times no longer holds its successor back. */
export const PREDECESSOR_MAX_TRIES = 3;
/** A successor queued longer than this ago stops waiting for its predecessor. */
export const PREDECESSOR_MAX_WAIT_MS = 600_000;

/**
 * Whether `pred` still holds `waiter` back. Released once the predecessor is
 * gone or set aside, has failed {@link PREDECESSOR_MAX_TRIES} times, or the
 * waiter has been queued over {@link PREDECESSOR_MAX_WAIT_MS}. The
 * predecessor itself stays queued and keeps replaying (a late Depart that
 * then 409s is set aside for the sync screen). Mirrored in sw-replay.js.
 */
export function predecessorBlocks(pred: QueuedItem | undefined, waiter: QueuedItem, now: number): boolean {
  if (!pred || pred.failed) return false;
  const tries = Math.max(pred.attempts ?? 0, pred.transientTries ?? 0);
  if (tries >= PREDECESSOR_MAX_TRIES) return false;
  return now - waiter.createdAt <= PREDECESSOR_MAX_WAIT_MS;
}

/** Max replay attempts for a permanent client-error response before an item is set aside as `failed`. */
const MAX_RETRIES = 3;

/**
 * True for any 4xx that means "this request will never succeed as-is": a
 * malformed/invalid body (400/413/415/422), an auth problem (401/403), a
 * vanished resource (404), or any other client-error status not explicitly
 * carved out below. These get the same bounded-retry-then-set-aside
 * treatment — retrying an identical body against an expired token or an
 * already-rejected record forever would otherwise hammer the server on the
 * 30 s auto-flush cadence (see `useOfflineQueue`).
 *
 * Deliberately a RANGE predicate rather than an enumerated set: an earlier
 * enumerated `PERMANENT_REJECTION_STATUSES` set missed 415 (Unsupported
 * Media Type, returned by `/api/mobile/photos` for a bad content type) —
 * treated as transient, it retried forever instead of being set aside. Any
 * future 4xx the server starts returning is covered by default instead of
 * requiring someone to remember to add it to a list.
 *
 * 408 (Request Timeout) and 429 (Too Many Requests) are the two carve-outs:
 * both are meant to be retried, not given up on — 5xx is likewise
 * deliberately excluded (transient, worth retrying indefinitely).
 */
export function isPermanentRejection(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/** Baseline wait before retrying a transient failure again (ms) — see {@link shouldWaitBeforeRetry}. */
const BACKOFF_BASE_MS = 30_000;
/** Cap on the exponential backoff wait (ms). */
const BACKOFF_MAX_MS = 30 * 60_000;

/**
 * In-memory transient-failure backoff, keyed by item id — deliberately NOT
 * derived from the queued record. `flushQueue` skips re-writing the record
 * when a transient (5xx/429) outcome is byte-identical to the last one (see
 * the write-dedup logic there), so a record-based backoff computed from
 * `attempts`/`lastAttemptAt` would freeze at its very first window forever
 * once the server starts returning the exact same error — precisely the
 * case this exists to protect (a large upload stuck behind a captive
 * portal, say). Losing this map on a page reload is fine: a reload is a
 * reasonable moment to retry a stuck item immediately rather than wait out
 * an escalated window.
 */
const backoff = new Map<string, { failures: number; nextAttemptAt: number }>();

/** Records one more transient failure for `id`, escalating its backoff window. */
function noteTransientFailure(id: string, now: number): void {
  const prev = backoff.get(id);
  const failures = (prev?.failures ?? 0) + 1;
  const wait = Math.min(BACKOFF_BASE_MS * 2 ** (failures - 1), BACKOFF_MAX_MS);
  backoff.set(id, { failures, nextAttemptAt: now + wait });
}

/**
 * True while `id` is still inside its exponential backoff window from a
 * prior transient (5xx/429) failure — the wait doubles each failure (30 s,
 * 60 s, 120 s, …) up to {@link BACKOFF_MAX_MS}, so a large photo stuck
 * behind a flaky link isn't re-uploaded on every 30 s auto-flush pass
 * forever.
 *
 * Cleared on:
 *  - success/409 (`removeQueued`) — the item is gone, nothing left to back off;
 *  - a network failure (`flushQueue`) — that resolves the moment the link
 *    returns, so it should retry on the very next pass rather than wait out
 *    a window;
 *  - a single user-initiated retry (`retryQueued`) — an explicit retry
 *    restarts escalation from scratch rather than honoring a window set by
 *    an unattended auto-flush;
 *  - a BULK or forced retry (`retryAllShared`/`requestImmediateFlush` in
 *    `useOfflineQueue.ts`) — both call {@link resetBackoff} with no `id`
 *    (every id) after resetting, for the same "explicit retry restarts
 *    escalation" reason as `retryQueued`, just at bulk scope;
 *  - `clearQueue` — the whole store is wiped, so any backoff state left
 *    over would be meaningless (and, if an id happens to be reused, wrong).
 *
 * Does NOT apply to a permanent rejection (see {@link isPermanentRejection})
 * — those already have their own bounded retries-then-set-aside sequence
 * ({@link MAX_RETRIES}), which this must not slow down or interfere with.
 */
export function shouldWaitBeforeRetry(id: string, now: number): boolean {
  const entry = backoff.get(id);
  return entry != null && now < entry.nextAttemptAt;
}

/** Test-only / user-retry hook: forgets backoff state for one id, or every id when omitted. */
export function resetBackoff(id?: string): void {
  if (id == null) backoff.clear();
  else backoff.delete(id);
}

/**
 * Ids currently being sent live by `submitOrQueue`, keyed to a count rather
 * than a boolean so two concurrent submits of the same id (e.g. a rapid
 * double-tap) don't clobber each other: if A and B both mark, and A's
 * `finally` clears first, the id must stay in flight until B also clears.
 * `flushQueue` skips ids present here so a reconnect flush cannot replay a
 * stale queued twin while a newer body is still in flight (the /save
 * endpoint has no server-side dedupe).
 */
const inFlight = new Map<string, number>();

/** Marks `id` as being sent live right now — see {@link inFlight}. */
export function markInFlight(id: string): void {
  inFlight.set(id, (inFlight.get(id) ?? 0) + 1);
}

/** Clears one in-flight mark for `id`; only removed once every marker has cleared. */
export function clearInFlight(id: string): void {
  const remaining = (inFlight.get(id) ?? 1) - 1;
  if (remaining > 0) {
    inFlight.set(id, remaining);
  } else {
    inFlight.delete(id);
  }
}

/** True while `id` has at least one outstanding live send. Exported for tests. */
export function isInFlight(id: string): boolean {
  return inFlight.has(id);
}

/**
 * Envelope for a multipart photo upload. Reassembled into `FormData` on
 * replay so the stored `Blob` rides along with its sibling form fields.
 */
export interface PhotoUploadBody {
  /** The captured image. */
  blob: Blob;
  /** Multipart field name for the file part (defaults to `file`). */
  fieldName?: string;
  /** Filename to advertise in the multipart part. */
  fileName?: string;
  /** Sibling text fields appended to the same `FormData`. */
  fields?: Record<string, string>;
}

function isPhotoUploadBody(value: unknown): value is PhotoUploadBody {
  return (
    typeof value === 'object' &&
    value !== null &&
    'blob' in value &&
    (value as { blob: unknown }).blob instanceof Blob
  );
}

let dbPromise: Promise<IDBDatabase> | null = null;

/** Opens (and lazily caches) the IndexedDB connection. SSR-safe: rejects when `indexedDB` is unavailable. */
function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open offline DB'));
    request.onblocked = () => reject(new Error('IndexedDB open blocked by another connection'));
  });

  // If opening fails, allow a later retry rather than caching the rejection forever.
  dbPromise.catch(() => {
    dbPromise = null;
  });

  return dbPromise;
}

/** Wraps an IDBRequest in a promise. */
function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

/** Adds (or replaces, by id) an item at the tail of the queue. */
export interface EnqueueOptions {
  /**
   * Ask the worker to replay the queue via Background Sync once this item
   * lands (default `true`). Pass `false` for an item that can never be
   * auto-replayed anyway — e.g. a photo enqueued PRE-FAILED
   * (`queuePhotoRefused`) — so a doomed retry isn't scheduled for it.
   */
  requestSync?: boolean;
}

export async function enqueue(item: QueuedItem, opts: EnqueueOptions = {}): Promise<void> {
  const owned = { ...item, ownerId: item.ownerId === undefined ? currentOwnerId() : item.ownerId };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const request = store.get(item.id);
    request.onsuccess = () => {
      const previous = request.result as QueuedItem | undefined;
      if (previous && (!owned.ownerId || previous.ownerId !== owned.ownerId)) {
        reject(new Error('Queue ID belongs to another or unknown owner; retained original item'));
        tx.abort();
        return;
      }
      store.put(owned.keepPosition && previous ? { ...owned, createdAt: previous.createdAt } : owned);
    };
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to enqueue item'));
    tx.onabort = () => reject(tx.error ?? new Error('Enqueue transaction aborted'));
  });
  // Ask the worker to replay the queue even if the tab closes before the
  // in-page 30 s auto-flush runs. Advisory (feature-detected, never throws).
  if (opts.requestSync !== false) {
    void requestBackgroundSync();
  }
}

/** Returns a copy of `item` with the claim stamp removed — see {@link claimQueued}. */
function withoutClaim(item: QueuedItem): QueuedItem {
  const next = { ...item };
  delete next.claimedUntil;
  return next;
}

/**
 * Attempts to claim `id` for the next `ttlMs` so exactly one replayer (this
 * page's `flushQueue`, a concurrent `submitOrQueue` live send, or the
 * worker's Background Sync) can send it at a time — see the module doc for
 * why this still matters even though every endpoint dedupes on a client id.
 * `ttlMs` defaults to the write timeout plus {@link CLAIM_GRACE_MS} — see
 * the module doc's "A claim is held for..." paragraph for why the margin
 * matters and what it does not close.
 *
 * One `readwrite` transaction: reads the current record, and — only if it is
 * both present and not already claimed by someone else's still-live stamp —
 * writes it back with a fresh `claimedUntil` and returns that stamped copy.
 * Returns `null` when the item is missing, or when another claim has not yet
 * expired.
 */
export async function claimQueued(
  id: string,
  ttlMs: number = DEFAULT_WRITE_TIMEOUT_MS + CLAIM_GRACE_MS,
  ownerId = currentOwnerId(),
): Promise<QueuedItem | null> {
  const db = await openDb();
  return new Promise<QueuedItem | null>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const getRequest = store.get(id);
    let claimed: QueuedItem | null = null;
    getRequest.onsuccess = () => {
      const existing = getRequest.result as QueuedItem | undefined;
      if (!existing || !ownerId || existing.ownerId !== ownerId) return; // resolves null on complete — nothing to claim.
      const now = Date.now();
      if (existing.claimedUntil != null && existing.claimedUntil > now) return; // held by someone else.
      const stamped: QueuedItem = { ...existing, claimedUntil: now + ttlMs };
      store.put(stamped);
      claimed = stamped;
    };
    getRequest.onerror = () => reject(getRequest.error ?? new Error('Failed to read item to claim'));
    tx.oncomplete = () => resolve(claimed);
    tx.onerror = () => reject(tx.error ?? new Error('Claim transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('Claim transaction aborted'));
  });
}

/**
 * Releases a claim taken by {@link claimQueued} early (before its `ttlMs`
 * elapses). No-op if the item is gone. When `expectedClaimedUntil` is
 * given, ALSO no-ops when the record's current `claimedUntil` no longer
 * matches it — this call's own claim may have expired mid-flight and been
 * re-claimed by another replayer before this runs (e.g. `submitOrQueue`'s
 * `finally`); releasing unconditionally would strip THEIR live claim.
 */
export async function releaseClaim(id: string, expectedClaimedUntil?: number, ownerId = currentOwnerId()): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const getRequest = store.get(id);
    getRequest.onsuccess = () => {
      const existing = getRequest.result as QueuedItem | undefined;
      if (!existing || !ownerId || existing.ownerId !== ownerId) return;
      if (expectedClaimedUntil !== undefined && existing.claimedUntil !== expectedClaimedUntil) {
        console.debug(
          '[offline queue] skip releasing claim for',
          id,
          '— claim stamp mismatch (record changed since this caller claimed it)',
        );
        return;
      }
      store.put(withoutClaim(existing));
    };
    getRequest.onerror = () => reject(getRequest.error ?? new Error('Failed to read item to release'));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Release transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('Release transaction aborted'));
  });
}

/**
 * Read-modify-write a single record in one transaction: `fn` receives the
 * CURRENT stored record (not a stale snapshot) and returns the record to
 * persist, or `null` to leave it untouched. A no-op — `fn` is never called —
 * when the id has been deleted meanwhile (e.g. the runner discarded it, or a
 * concurrent pass already removed it on success), so a slow bookkeeping
 * write can never resurrect a record someone else just deleted.
 *
 * @returns whether `fn` actually produced a write (`false` when the id was
 * missing, or `fn` returned `null`). A replayer's write-back uses this (via
 * {@link guardStamp}) to keep its own outcome counters honest — see
 * `flushQueue`.
 */
export async function updateQueued(
  id: string,
  fn: (current: QueuedItem) => QueuedItem | null,
  ownerId = currentOwnerId(),
): Promise<boolean> {
  const db = await openDb();
  return new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const getRequest = store.get(id);
    let wrote = false;
    getRequest.onsuccess = () => {
      const existing = getRequest.result as QueuedItem | undefined;
      if (!existing || !ownerId || existing.ownerId !== ownerId) return; // deleted meanwhile — nothing to update.
      const next = fn(existing);
      if (next) {
        store.put(next);
        wrote = true;
      }
    };
    getRequest.onerror = () => reject(getRequest.error ?? new Error('Failed to read item to update'));
    tx.oncomplete = () => resolve(wrote);
    tx.onerror = () => reject(tx.error ?? new Error('Update transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('Update transaction aborted'));
  });
}

/**
 * Wraps a write-back `fn` (for {@link updateQueued}) with an identity check:
 * if the record's CURRENT `claimedUntil` no longer equals the stamp this
 * replayer took when it claimed the item, `fn` is skipped entirely and the
 * write becomes a no-op (logged at `debug`, not an error — see the module
 * doc's "A claim alone is not enough..." paragraph for the race this closes:
 * a discard-then-resubmit under the SAME stable client id while a slow
 * in-flight replay of the discarded item is still on the wire).
 */
function guardStamp(
  id: string,
  expectedClaimedUntil: number | undefined,
  fn: (current: QueuedItem) => QueuedItem | null,
): (current: QueuedItem) => QueuedItem | null {
  return (current) => {
    if (current.claimedUntil !== expectedClaimedUntil) {
      console.debug(
        '[offline queue] skip write-back for',
        id,
        '— claim stamp mismatch (record changed since this replayer claimed it)',
      );
      return null;
    }
    return fn(current);
  };
}

/** Returns only this owner's queued items in insertion (createdAt) order. Legacy ownerless data stays quarantined. */
export async function listQueued(ownerId = currentOwnerId()): Promise<QueuedItem[]> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const index = tx.objectStore(STORE).index('createdAt');
  const items = await promisifyRequest(index.getAll());
  return (items as QueuedItem[]).filter((item) => ownerId && item.ownerId === ownerId);
}

/** Recovery notice only: never expose unknown-owner payloads to the signed-in user. */
export async function legacyQueuedCount(): Promise<number> {
  const db = await openDb();
  const items = await promisifyRequest(db.transaction(STORE, 'readonly').objectStore(STORE).getAll()) as QueuedItem[];
  return items.filter((item) => !item.ownerId).length;
}

/**
 * Removes a single item by id (no-op if it is already gone). Also forgets
 * any in-memory backoff state for it.
 *
 * When `expectedClaimedUntil` is given, ALSO no-ops when the record's
 * current `claimedUntil` no longer matches it — meaning this id no longer
 * refers to the record this caller claimed (see the module doc: the runner
 * discarded the claimed item and resubmitted the same form, minting a
 * fresh, unrelated record under the same stable client id). Omit it for an
 * unconditional delete (e.g. a manual discard, or a live send's best-effort
 * stale-twin cleanup, where there is nothing to protect).
 *
 * @returns whether an item was actually deleted.
 */
export async function removeQueued(id: string, expectedClaimedUntil?: number, ownerId = currentOwnerId()): Promise<boolean> {
  const db = await openDb();
  return new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    let removed = false;
    {
      const getRequest = store.get(id);
      getRequest.onsuccess = () => {
        const existing = getRequest.result as QueuedItem | undefined;
        if (!existing || !ownerId || existing.ownerId !== ownerId) return; // already gone — nothing to do.
        if (expectedClaimedUntil !== undefined && existing.claimedUntil !== expectedClaimedUntil) {
          console.debug(
            '[offline queue] skip removing',
            id,
            '— claim stamp mismatch (record changed since this replayer claimed it)',
          );
          return;
        }
        store.delete(id);
        removed = true;
      };
      getRequest.onerror = () => reject(getRequest.error ?? new Error('Failed to read item before removing'));
    }
    tx.oncomplete = () => {
      backoff.delete(id);
      resolve(removed);
    };
    tx.onerror = () => reject(tx.error ?? new Error('Failed to remove item'));
    tx.onabort = () => reject(tx.error ?? new Error('Remove transaction aborted'));
  });
}

/** Removes the current owner's queued items only; other owners and legacy data remain intact. */
export async function clearQueue(ownerId = currentOwnerId()): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (ownerId && cursor.value.ownerId === ownerId) cursor.delete();
      cursor.continue();
    };
    tx.oncomplete = () => {
      backoff.clear();
      resolve();
    };
    tx.onerror = () => reject(tx.error ?? new Error('Failed to clear queue'));
    tx.onabort = () => reject(tx.error ?? new Error('Clear transaction aborted'));
  });
}

/** Returns the number of items currently queued. */
export async function queueCount(): Promise<number> {
  return (await listQueued()).length;
}

/**
 * HTTP statuses that mean the REQUEST BODY ITSELF is what's wrong (too
 * large, wrong media type, malformed/invalid) — as opposed to an auth
 * problem (401/403) where a fresh login can plausibly change the outcome.
 * Retrying an item last rejected for one of these is already known
 * permanent: the exact same body will fail the exact same way. See the
 * conditional retry budget in {@link retryQueued}.
 */
const BODY_REFUSAL_STATUSES = new Set([400, 413, 415, 422]);

/**
 * Clears the set-aside state so the next flush pass replays the item: drops
 * `failed` (so it is eligible again), `lastStatus`/`lastError` (so a reset
 * row no longer shows the old failure, or re-triggers the sync screen's
 * session-expired prompt off a stale 401), AND `lastAttemptAt` (purely
 * informational at this point — the backoff itself lives in memory, see
 * {@link shouldWaitBeforeRetry}, and is cleared below; `shouldWaitBeforeRetry`
 * no longer reads any record field, but this keeps the record itself from
 * showing a stale timestamp). `attempts` is kept as a historical trail.
 * No-op when the item is absent.
 *
 * `retries` is NOT always cleared: an item whose last rejection was a
 * body-shaped refusal ({@link BODY_REFUSAL_STATUSES} — the body itself is
 * too large or malformed) gets exactly ONE more attempt (`MAX_RETRIES - 1`)
 * rather than a full fresh budget — a resubmit of the exact same body will
 * fail the exact same way, so a full budget would mean three re-uploads of
 * an oversized photo over ~90 s on a single Retry tap. Auth (401/403) and
 * any other rejection gets the full budget back, because the situation may
 * genuinely have changed (a new token, a since-fixed record).
 *
 * The read and write happen in a SINGLE `readwrite` transaction (rather than
 * a separate read then a separate `enqueue`) so a concurrent `flushQueue`
 * pass replaying the same item can't interleave between the two — either
 * this reset lands wholly before or wholly after that pass's own put.
 *
 * Also forgets `id`'s in-memory backoff state — a user-initiated retry must
 * bypass exponential backoff entirely; that backoff exists to protect an
 * unattended auto-flush from hammering a stuck item, not to make a runner
 * who explicitly asked to retry wait up to 30 minutes.
 *
 * Does NOT touch an item under a LIVE claim (`claimedUntil` in the future —
 * see {@link claimQueued}): some replayer (the worker's Background Sync, or
 * a live `submitOrQueue` send) is sending this EXACT record right now, and
 * forcing a reset-and-resend here would fire a concurrent second send of
 * the same body. The server's client-id dedupe (`clientPhotoId` for
 * `/api/mobile/photos`) only catches a SEQUENTIAL repeat — two simultaneous
 * sends can both pass its `WHERE NOT EXISTS` guard. An EXPIRED claim (the replayer that took it died, or
 * never wrote back) is still stripped and the item still reset — that is
 * the stale-claim case this function's "should never block an explicit
 * retry" behaviour is for.
 */
export type RetryQueuedResult = 'reset' | 'in-flight' | 'missing';

/** The record with its set-aside state cleared — see {@link retryQueued}'s doc. */
function resetForRetry(existing: QueuedItem): QueuedItem {
  const rest: QueuedItem = { ...existing };
  delete rest.failed;
  const bodyRefusal = existing.lastStatus != null && BODY_REFUSAL_STATUSES.has(existing.lastStatus);
  if (bodyRefusal) {
    rest.retries = MAX_RETRIES - 1;
  } else {
    delete rest.retries;
  }
  // shouldWaitBeforeRetry reads none of these off the record (backoff
  // lives in the in-memory map) — cleared here purely so the record
  // itself, and the sync screen, stop showing the old failure.
  delete rest.lastStatus;
  delete rest.lastError;
  delete rest.lastAttemptAt;
  delete rest.pendingSince;
  delete rest.needsAttention;
  delete rest.lastCode;
  // An EXPIRED claim never blocks an explicit user-initiated retry.
  delete rest.claimedUntil;
  return rest;
}

/** Every item linked to `id` through `waitsFor`, either direction (a PNG → sign → generate chain). */
function waitsForChain(items: readonly QueuedItem[], id: string): Set<string> {
  const chain = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const item of items) {
      if (!item.waitsFor) continue;
      const pred = item.waitsFor;
      if (chain.has(item.id) && !chain.has(pred)) {
        chain.add(pred);
        grew = true;
      } else if (chain.has(pred) && !chain.has(item.id)) {
        chain.add(item.id);
        grew = true;
      }
    }
  }
  return chain;
}

/**
 * A retry of one link of a `waitsFor` chain re-queues the whole chain: every
 * other set-aside item of it (e.g. the sign and generate that were set aside
 * because their signature PNG was) is reset too. Live-claimed items are left
 * alone. Never throws.
 */
async function retryLinked(id: string, ownerId: string): Promise<void> {
  try {
    const items = await listQueued(ownerId);
    const chain = waitsForChain(items, id);
    const now = Date.now();
    const linked = items.filter(
      (item) => item.id !== id && chain.has(item.id) && item.failed && !(item.claimedUntil != null && item.claimedUntil > now),
    );
    await Promise.all(linked.map(async (item) => {
      await updateQueued(item.id, (current) => (current.failed ? resetForRetry(current) : current), ownerId);
      backoff.delete(item.id);
    }));
  } catch (err) {
    console.error('[offline queue] failed to re-queue the linked items of', id, err);
  }
}

export async function retryQueued(id: string, ownerId = currentOwnerId()): Promise<RetryQueuedResult> {
  const db = await openDb();
  return new Promise<RetryQueuedResult>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const getRequest = store.get(id);
    let result: RetryQueuedResult = 'missing';
    getRequest.onsuccess = () => {
      const existing = getRequest.result as QueuedItem | undefined;
      if (!existing || !ownerId || existing.ownerId !== ownerId) return; // Nothing to reset — resolves 'missing' below.
      if (existing.claimedUntil != null && existing.claimedUntil > Date.now()) {
        result = 'in-flight';
        return; // Live claim — leave the item untouched, see the doc above.
      }
      const rest = resetForRetry(existing);
      store.put(rest);
      result = 'reset';
    };
    getRequest.onerror = () => reject(getRequest.error ?? new Error('Failed to read item to retry'));
    tx.oncomplete = () => {
      backoff.delete(id);
      if (result === 'reset' && ownerId) {
        void retryLinked(id, ownerId).then(() => resolve(result));
      } else {
        resolve(result);
      }
    };
    tx.onerror = () => reject(tx.error ?? new Error('Retry transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('Retry transaction aborted'));
  });
}

/**
 * Call after a fresh login: items previously set aside for an auth reason
 * (401/403 — see {@link isPermanentRejection}) get another chance
 * with the new token. Without this, an item that exhausted its retries
 * against an expired token would stay `failed` forever — logging back in
 * would never resurrect it, silently breaking the sync screen's promise
 * that queued items send once the runner logs back in.
 *
 * Resets every item whose LAST recorded attempt was a 401/403 (not only
 * those already flagged `failed` — an item mid-retry with an auth failure
 * gets the same fresh start rather than waiting out its remaining attempts
 * against a token that's already known to be stale).
 *
 * @returns the count of items successfully reset. Never throws — a listing
 * failure, or any individual item's `retryQueued` failure, is logged and
 * does not stop the rest.
 */
export async function retryAuthRejected(): Promise<number> {
  let items: QueuedItem[];
  try {
    items = await listQueued();
  } catch (err) {
    console.error('[offline queue] retryAuthRejected: failed to list queue', err);
    return 0;
  }

  const authRejected = items.filter(
    (item) => item.lastStatus === 401 || item.lastStatus === 403,
  );
  // Run in parallel: IndexedDB serialises readwrite transactions against the
  // same object store, and each `retryQueued` call is already a single
  // self-contained transaction, so concurrent calls here cannot interleave
  // or corrupt each other's read-modify-write. `allSettled` (not `all`) so
  // one item's IndexedDB failure can't reject this whole call — this
  // function must never throw — and the returned count only reflects items
  // that were actually reset.
  const results = await Promise.allSettled(authRejected.map((item) => retryQueued(item.id)));
  let resetCount = 0;
  for (let i = 0; i < results.length; i++) {
    const outcome = results[i];
    if (outcome.status === 'fulfilled') {
      // Only an actual reset counts — 'in-flight' (a live claim, some
      // other replayer sending this exact item right now) and 'missing'
      // deliberately left the item untouched.
      if (outcome.value === 'reset') resetCount += 1;
    } else {
      console.error('[offline queue] failed to reset item', authRejected[i].id, outcome.reason);
    }
  }
  return resetCount;
}

/**
 * Drops one item without sending it (the runner chose to discard, from
 * `/m/sync`). Clears the item's stable client-id scope FIRST, when it has
 * one — see the module doc's "A claim alone is not enough..." paragraph:
 * without this, a runner who discards a queued write and then resubmits
 * the same form would reuse the SAME stable client id (still cached in
 * localStorage), landing the fresh resubmission under the exact id a slow
 * in-flight replay of the just-discarded item might still hold a claim on.
 * Clearing here mints a genuinely new id for the resubmission instead, so
 * the two records can never collide by id.
 *
 * Note: the scope-read and the delete are two SEPARATE transactions (not
 * one atomic read-modify-write), so there is a sub-millisecond window
 * between them. Accepted: this is a manual, human-initiated action (a
 * button tap), not a background race between automated replayers — the
 * gap is orders of magnitude shorter than anything a human interaction can
 * land inside.
 */
export async function discardQueued(id: string): Promise<void> {
  const ownerId = currentOwnerId();
  try {
    const db = await openDb();
    const existing = (await promisifyRequest(
      db.transaction(STORE, 'readonly').objectStore(STORE).get(id),
    )) as QueuedItem | undefined;
    if (ownerId && existing?.ownerId === ownerId && existing.scope) clearStableClientId(existing.scope, ownerId);
  } catch (err) {
    console.error('[offline queue] failed to read item before discard', id, err);
  }
  await removeQueued(id, undefined, ownerId);
}

/** Builds the `fetch` init for a queued item, branching on the body shape. */
function buildRequestInit(item: QueuedItem, token: string | null): RequestInit {
  const headers: Record<string, string> = { ...(item.headers ?? {}) };
  if (token) headers.Authorization = `Bearer ${token}`;

  let body: BodyInit | undefined;

  if (item.body == null) {
    body = undefined;
  } else if (isPhotoUploadBody(item.body)) {
    const form = new FormData();
    const fieldName = item.body.fieldName ?? 'file';
    if (item.body.fileName) {
      form.append(fieldName, item.body.blob, item.body.fileName);
    } else {
      form.append(fieldName, item.body.blob);
    }
    for (const [key, value] of Object.entries(item.body.fields ?? {})) {
      form.append(key, value);
    }
    body = form;
    // Let the browser set the multipart boundary — never set Content-Type here.
  } else if (item.body instanceof FormData || item.body instanceof Blob) {
    body = item.body;
  } else if (typeof item.body === 'string') {
    body = item.body;
    if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
  } else {
    body = JSON.stringify(item.body);
    if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
  }

  // A per-item timeout so a captive-portal / half-dead link can't hang the
  // first replay forever and stall the whole drain. AbortSignal.timeout is
  // Safari/iOS 16+ only (same guard as `photoUpload.ts`) — on an older
  // WebView it would throw synchronously, and since this call sits OUTSIDE
  // flushQueue's fetch try/catch, an unguarded throw here would escape
  // flushQueue entirely and the queue would never drain on that device. Fall
  // back to no timeout there rather than crash the flush.
  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(DEFAULT_WRITE_TIMEOUT_MS)
      : undefined;

  return { method: item.method, headers, body, signal };
}

/** Copy of `item` with the outcome of one replay attempt recorded (for the sync screen). */
function withAttempt(item: QueuedItem, status: number, error: string): QueuedItem {
  return {
    ...item,
    attempts: (item.attempts ?? 0) + 1,
    lastStatus: status,
    lastError: error.slice(0, 200),
    lastAttemptAt: Date.now(),
  };
}

/**
 * Replays every queued item, oldest first.
 *
 * Behaviour:
 *  - removes items that return a 2xx (success) — and also 409 which signals the
 *    server already has the record (true dedupe) so retrying is pointless;
 *    a failed `removeQueued` here is logged and does not abort the pass —
 *    the item is simply resent next time, which the server dedupes;
 *  - on a permanent client-error response (any 4xx except 408/429 — see
 *    {@link isPermanentRejection}) keeps the item and increments its
 *    `retries`; after {@link MAX_RETRIES} failed attempts it is set aside
 *    (`failed: true`, console.warn'd) so it stops retrying but stays listable
 *    — this bounds a stale-token/invalid-record item so the 30 s auto-flush
 *    cadence (see `useOfflineQueue`) doesn't hammer it forever;
 *  - EXCEPT a 400 `MILEAGE_BELOW_SERVICE`: set aside on the first refusal
 *    with `needsAttention` and the CCR-facing notice as `lastError` — only
 *    a corrected reading can succeed (see `QueuedItem.needsAttention`);
 *  - keeps items on other non-2xx responses (5xx, 408, 429) for a later attempt,
 *    uncounted — those are transient;
 *  - STOPS the whole flush on a network error or per-item timeout (45 s) —
 *    offline mid-flush, or a captive-portal link that never answers — so
 *    order is preserved and we do not hammer a dead connection;
 *  - skips items currently being sent live (see `markInFlight`);
 *  - skips a transient failure still inside its in-memory exponential
 *    backoff window (see {@link shouldWaitBeforeRetry}) so a large photo
 *    stuck behind a flaky link isn't re-uploaded on every pass.
 *
 * Every non-2xx/409 attempt (including the network-error/timeout case) also
 * records bookkeeping — `attempts`, `lastStatus` (0 for a network error),
 * `lastError`, `lastAttemptAt` — on the item so the sync screen can show why
 * a write hasn't gone through yet. A network failure or a transient failure
 * that is byte-identical to the last recorded one (same status, same body)
 * is NOT re-recorded — nothing changed, so the item is left as-is rather
 * than churning an IndexedDB write every pass. The in-memory backoff still
 * escalates on every transient outcome regardless of that write-dedup.
 *
 * Items already flagged `failed` are skipped entirely.
 *
 * @param getToken supplies the current bearer token (or null if logged out).
 * @returns counts of `sent` (removed) and `failed` (kept) items this pass.
 */
/** `waiter`'s predecessor still holds it back. A read failure counts as pending (keep order). */
async function predecessorPending(waiter: QueuedItem, ownerId: string): Promise<boolean> {
  try {
    const pred = (await listQueued(ownerId)).find((item) => item.id === waiter.waitsFor);
    return predecessorBlocks(pred, waiter, Date.now());
  } catch {
    return true;
  }
}

/**
 * Book-keeping for a 409 SIGNATURE_PENDING ("not yet"): transient backoff and
 * `pendingSince`, or — once the predecessor is set aside or 24 h have passed
 * — set the item aside (see `stalledPendingMessage`). Returns whether a
 * write landed.
 */
async function recordPending(claimed: QueuedItem, ownerId: string): Promise<boolean> {
  noteTransientFailure(claimed.id, Date.now());
  const predecessor = claimed.waitsFor
    ? (await listQueued(ownerId).catch(() => [] as QueuedItem[])).find((i) => i.id === claimed.waitsFor)
    : undefined;
  return updateQueued(
    claimed.id,
    guardStamp(claimed.id, claimed.claimedUntil, (current) => {
      const now = Date.now();
      const stalled = stalledPendingMessage(current, predecessor, now);
      const tried = { ...current, transientTries: (current.transientTries ?? 0) + 1, pendingSince: current.pendingSince ?? now };
      if (stalled) return withoutClaim({ ...withAttempt(tried, 409, stalled), failed: true });
      return withoutClaim(withAttempt(tried, 409, 'Waiting for the signature to sync'));
    }),
    ownerId,
  ).catch((err: unknown) => {
    console.error('[offline queue] failed to record attempt', claimed.id, err);
    return false;
  });
}

/**
 * The queue as it is now, for a 409 whose meaning depends on what else is
 * still queued (STAGE_INCOMPLETE on a voucher sign, SIGNATURES_MISSING on a
 * Submit — see conflict409.ts); [] for every other 409. A read failure falls
 * back to the pass's snapshot.
 */
async function queueFor409(body: Record<string, unknown>, ownerId: string, snapshot: QueuedItem[]): Promise<QueuedItem[]> {
  if (!needsQueueFor409(body)) return [];
  return listQueued(ownerId).catch(() => snapshot);
}

export async function flushQueue(
  getToken: () => string | null,
): Promise<{ sent: number; failed: number }> {
  const token = getToken();
  const ownerId = ownerFromToken(token);
  if (!ownerId) return { sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;

  let items: QueuedItem[];
  try {
    items = await listQueued(ownerId);
  } catch {
    return { sent: 0, failed: 0 };
  }

  for (const snapshot of items) {
    if (getToken() !== token) break;
    // Items that already exhausted their retries are set aside, not replayed.
    if (snapshot.failed) continue;
    // A live `submitOrQueue` send for this id is in flight right now — skip
    // it this pass so we don't replay a stale body over a newer one.
    if (inFlight.has(snapshot.id)) continue;
    // A transient failure is still inside its exponential backoff window.
    if (shouldWaitBeforeRetry(snapshot.id, Date.now())) continue;
    // Its predecessor (e.g. a Depart before this Start) has not drained yet.
    if (snapshot.waitsFor && (await predecessorPending(snapshot, ownerId))) continue;

    // Claim the item so a concurrent replayer (the worker's Background Sync,
    // or a live `submitOrQueue` send racing a reconnect) cannot send it at
    // the same time — see the module doc for why the server-side dedupe does
    // not make this redundant. `claimed` is the freshest DB record, not the
    // (possibly stale) snapshot above; every write below is derived from it.
    // (A replayer killed mid-send just leaves the item claimed until the
    // stamp naturally expires — a bounded delay, not a bug; see the module
    // doc.)
    const claimed = await claimQueued(snapshot.id, undefined, ownerId).catch((err: unknown) => {
      console.error('[offline queue] failed to claim item', snapshot.id, err);
      return null;
    });
    if (!claimed) continue; // held by another replayer, or removed meanwhile.
    if (claimed.failed) {
      // Set aside by whoever held the claim just now — release and move on.
      await releaseClaim(claimed.id, claimed.claimedUntil, ownerId).catch(() => undefined);
      continue;
    }

    if (getToken() !== token) {
      await releaseClaim(claimed.id, claimed.claimedUntil, ownerId);
      break;
    }
    const init = buildRequestInit(claimed, token);

    let response: Response;
    try {
      response = await fetch(claimed.url, init);
    } catch {
      // Network error: connection dropped. Resolves the moment the link
      // returns, so it must retry on the very next pass — forget any
      // backoff state (there shouldn't be any, but a permanent-rejection
      // item can't have any either way). Record the FIRST offline
      // observation so the sync screen can show it; a consecutive network
      // failure (already `lastStatus === 0`) has nothing new to log, so the
      // write-back below just releases the claim without changing anything
      // else. `guardStamp`: no-ops instead of touching a record this
      // replayer no longer owns (see the module doc). Stop flushing either
      // way — keep remaining items.
      resetBackoff(claimed.id);
      await updateQueued(
        claimed.id,
        guardStamp(claimed.id, claimed.claimedUntil, (current) =>
          current.lastStatus === 0 ? withoutClaim(current) : withoutClaim(withAttempt(current, 0, 'network')),
        ),
        ownerId,
      ).catch((err: unknown) => {
        console.error('[offline queue] failed to record attempt', claimed.id, err);
      });
      break;
    }

    // A 409 is read once (from a clone) and classified — see conflict409.ts:
    // SIGNATURE_PENDING is "not yet" (falls through to the transient branch),
    // a conflictOn409 item is set aside, anything else is server-side dedupe.
    // A voucher sign's STAGE_INCOMPLETE waits while its draft / condition save is still queued.
    const body409 = response.status === 409 ? await read409Body(response) : null;
    const verdict = body409 ? classify409(claimed, body409, await queueFor409(body409, ownerId, items)) : null;
    if (verdict?.action === 'adopt') {
      const adopted = await updateQueued(
        claimed.id,
        guardStamp(claimed.id, claimed.claimedUntil, (current) => {
          // A fresh copy: the server's id in the body, the one-shot flag spent.
          const next: QueuedItem = {
            ...withAttempt(current, 409, `Adopted the server's id ${verdict.existingId}`),
            body: { ...(current.body as Record<string, unknown>), id: verdict.existingId },
          };
          delete next.adoptExistingIdOnce;
          return withoutClaim(next);
        }),
        ownerId,
      ).catch((err: unknown) => {
        console.error('[offline queue] failed to record attempt', claimed.id, err);
        return false;
      });
      if (adopted) failed += 1;
    } else if (verdict?.action === 'set-aside') {
      const conflictMessage = verdict.message;
      const conflictCode = typeof body409?.code === 'string' && body409.code ? { lastCode: body409.code.slice(0, 60) } : {};
      // This item opted into optimistic-concurrency semantics: a 409 means
      // someone else changed the record first, NOT "already applied, safe
      // to drop". Set aside immediately (no bounded-retry budget — retrying
      // an identical body will hit the same conflict every time) so it
      // surfaces on /m/sync, and do NOT clear the client-id scope: the
      // write did not land the way the caller intended.
      const wrote = await updateQueued(
        claimed.id,
        guardStamp(claimed.id, claimed.claimedUntil, (current) =>
          withoutClaim({ ...withAttempt(current, 409, conflictMessage), ...conflictCode, failed: true }),
        ),
        ownerId,
      ).catch((err: unknown) => {
        console.error('[offline queue] failed to record attempt', claimed.id, err);
        return false;
      });
      if (wrote) failed += 1;
    } else if (response.ok || verdict?.action === 'drop') {
      // 2xx, or server-side dedupe (409) — the record exists; safe to drop.
      try {
        // `expectedClaimedUntil` here is the SAME `guardStamp` identity
        // check, expressed through `removeQueued`'s own stamp param since
        // there is no `fn` to wrap for a plain delete — see the module doc.
        const removed = await removeQueued(claimed.id, claimed.claimedUntil, ownerId);
        if (removed) {
          sent += 1;
          // The write has now actually reached the server (this pass, not
          // the original live attempt) — release the stable client id so
          // the next visit to this scope mints a fresh one instead of
          // dedupe-ing onto this now-drained record. No-op for items with
          // no scope (e.g. a detailing draft save).
          if (claimed.scope) clearStableClientId(claimed.scope, ownerId);
        }
      } catch (err) {
        // One bad IndexedDB delete must not abort the whole pass — the item
        // just gets resent next time, which the server dedupes harmlessly.
        console.error('[offline queue] failed to remove sent item', claimed.id, err);
      }
    } else if (verdict?.action === 'retry') {
      if (await recordPending(claimed, ownerId)) failed += 1;
    } else if (verdict?.action !== 'wait' && isPermanentRejection(response.status)) {
      // Permanent client-side rejection: retry a bounded number of times,
      // then set aside so a stale token / invalid record isn't hammered forever.
      const retries = (claimed.retries ?? 0) + 1;
      const detail = await response.text().catch(() => '');
      // A body only the CCR can correct: set aside now, never re-sent as-is.
      const attention = response.status === 400 ? mileageRejectionFromText(detail) : null;
      const recordAttempt = (err: unknown) => {
        console.error('[offline queue] failed to record attempt', claimed.id, err);
        return false;
      };
      const wrote = await updateQueued(
        claimed.id,
        guardStamp(claimed.id, claimed.claimedUntil, (current) => {
          if (attention) {
            const flagged = withAttempt(current, response.status, mileageRejectionNotice(attention));
            return withoutClaim({ ...flagged, retries, failed: true, needsAttention: attention });
          }
          const next = withAttempt(current, response.status, detail);
          if (retries >= MAX_RETRIES) {
            console.warn(
              `[offline queue] item ${claimed.id} (${claimed.kind}) rejected (${response.status}) after ${retries} attempts; setting aside.`,
              detail,
            );
            return withoutClaim({ ...next, retries, failed: true });
          }
          return withoutClaim({ ...next, retries });
        }),
        ownerId,
      ).catch(recordAttempt);
      if (wrote) failed += 1;
    } else {
      // 5xx / 429 / a "not yet" 409 (`wait`) — transient, keep for the next
      // pass uncounted. Escalates the in-memory backoff on EVERY transient
      // outcome, independent of whether the record below gets re-put.
      noteTransientFailure(claimed.id, Date.now());
      // Byte-identical to the last recorded outcome (same status, same
      // body) → nothing new to log, the write-back just releases the claim.
      const detail = verdict?.action === 'wait' ? verdict.message : await response.text().catch(() => '');
      const wrote = await updateQueued(
        claimed.id,
        guardStamp(claimed.id, claimed.claimedUntil, (current) => {
          const tried = { ...current, transientTries: (current.transientTries ?? 0) + 1 };
          if (current.lastStatus === response.status && current.lastError === detail.slice(0, 200)) {
            return withoutClaim(tried);
          }
          return withoutClaim(withAttempt(tried, response.status, detail));
        }),
        ownerId,
      ).catch((err: unknown) => {
        console.error('[offline queue] failed to record attempt', claimed.id, err);
        return false;
      });
      if (wrote) failed += 1;
    }
  }

  return { sent, failed };
}
