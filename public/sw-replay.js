/*
 * FleetOps Background Sync replay (Module G — offline phase 2b).
 *
 * Loaded into the service worker's global scope via `importScripts('/sw-replay.js')`
 * from `sw.js`. Split into its own file (rather than living inline in sw.js)
 * so it can be loaded and unit-tested outside a real service worker — see
 * `src/lib/offline/swReplay.test.ts`.
 *
 * Chrome Android fires a `sync` event (tag `fleetops-flush`) when connectivity
 * returns, even after the tab is gone. The page's own `flushQueue`
 * (`src/lib/offline/queue.ts`) is the primary replayer; this is the safety
 * net. Both — plus a live `submitOrQueue` send — may run concurrently, which
 * is why every queued item carries a persisted `claimedUntil` stamp (see
 * `queue.ts`'s module doc): whichever replayer claims an item first is the
 * only one allowed to send it until the claim expires. This matters even
 * though every endpoint now dedupes on a stable client id
 * (`/api/mobile/photos` on `clientPhotoId` since phase 2c): those guards
 * catch a SEQUENTIAL repeat, but two simultaneous sends of the same photo
 * can both pass them and create a duplicate row.
 *
 * A worker must NEVER create or migrate the page's IndexedDB schema — both
 * `openDb` calls below abort their own `onupgradeneeded` and treat that as
 * "not ready yet, skip this sync" so the page's own `openDb` (in
 * `queue.ts`/`idbStorage.ts`) remains the only writer of schema. Versions
 * (1, 1) must stay in lockstep with those two modules.
 *
 * A claim alone is not enough: `deleteItem`/`updateItem` also verify the
 * record they are about to touch is STILL the one this worker claimed
 * (same `claimedUntil` stamp) before writing — see `queue.ts`'s module doc
 * ("A claim alone is not enough...") for the race this closes: a runner
 * can discard a claimed item from `/m/sync` and resubmit the same form,
 * which reuses the SAME stable client id and enqueues a fresh, unrelated
 * record under that same id while this worker's fetch for the discarded
 * item is still in flight.
 *
 * Each claim is held for `SYNC_TIMEOUT_MS + CLAIM_GRACE_MS` — margin so
 * the write-back always has time to land before the claim could naturally
 * expire and be re-taken by someone else. This does not close every race:
 * if the fetch is aborted (worker killed, connection drops) at the exact
 * moment the server actually applied the write, nobody learns it
 * succeeded and the item is kept for a later replay — absorbed by the
 * server's client-id dedupe (`/api/mobile/photos` on `clientPhotoId`).
 * The only residual is an item queued without such an id, by an app
 * version older than phase 2c. A worker
 * killed mid-send otherwise just leaves the item claimed until the stamp
 * expires (~40 s) — a bounded delay, not a bug.
 *
 * Bookkeeping mirrors `queue.ts`'s `flushQueue` exactly: 2xx/409 → remove
 * (UNLESS the item's `conflictOn409` is set, in which case a 409 instead
 * means an optimistic-concurrency conflict — set aside `failed` without
 * appending its scope to the drained-scopes list below); a permanent 4xx
 * (not 408/429) → bounded retries then `failed` — except a 400
 * `MILEAGE_BELOW_SERVICE`, set aside `failed` with `needsAttention` on the
 * first refusal; anything else → keep,
 * recording the attempt; a network error stops the batch. Bounded to
 * `MAX_ITEMS_PER_SYNC` items and re-registers the sync tag for the next
 * batch when more remain — Background Sync fires once per browser event,
 * not in a loop. The `sync` event handler below only REJECTS (letting
 * Chrome fall back to its own retry schedule) when that re-registration
 * call itself fails; an ordinary incomplete-but-re-registered pass, or a
 * pass that simply finished, both resolve cleanly.
 */

const QUEUE_DB = 'fleetops-offline';
const QUEUE_DB_VERSION = 1; // Must match src/lib/offline/queue.ts's DB_VERSION.
const QUEUE_STORE = 'queue';
const SESSION_DB = 'fleetops-query-cache';
const SESSION_DB_VERSION = 1; // Must match src/lib/offline/idbStorage.ts's DB_VERSION.
const SESSION_STORE = 'kv';
const TOKEN_KEY = 'fleetops_mobile_token_v2'; // src/lib/mobile/sessionMirror.ts's MIRRORED_TOKEN_KEY.
const DRAINED_SCOPES_KEY = 'fleetops_drained_scopes'; // Swept by src/lib/mobile/auth.tsx on session restore.

const SYNC_TAG = 'fleetops-flush'; // Must match src/lib/offline/backgroundSync.ts's BACKGROUND_SYNC_TAG.
const MAX_RETRIES = 3; // Must match src/lib/offline/queue.ts's MAX_RETRIES.
const MAX_ITEMS_PER_SYNC = 8;
const SYNC_TIMEOUT_MS = 30000;
const CLAIM_GRACE_MS = 10000; // Must match src/lib/offline/queue.ts's CLAIM_GRACE_MS.
const PREDECESSOR_MAX_TRIES = 3; // Must match src/lib/offline/queue.ts's PREDECESSOR_MAX_TRIES.
const PREDECESSOR_MAX_WAIT_MS = 600000; // Must match src/lib/offline/queue.ts's PREDECESSOR_MAX_WAIT_MS.

/** Opens `name` at `version` WITHOUT ever creating or upgrading it — aborts and rejects instead, meaning "not ready, skip this sync". */
function openDb(name, version) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = () => {
      req.transaction.abort();
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function ownerFromToken(token) {
  try {
    const [, encoded] = token.split('.');
    if (!encoded) return null;
    const payload = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')));
    return payload.type === 'mobile' && typeof payload.sub === 'string' && payload.sub.length ? payload.sub : null;
  } catch { return null; }
}

async function readToken(sessionDb) {
  if (!sessionDb.objectStoreNames.contains(SESSION_STORE)) return null;
  const value = await reqToPromise(sessionDb.transaction(SESSION_STORE, 'readonly').objectStore(SESSION_STORE).get(TOKEN_KEY));
  return typeof value === 'string' ? value : null;
}

/** Conditional read-modify-write: appends `scope` to the JSON array at `fleetops_drained_scopes`, deduped. Never throws. */
function appendDrainedScope(sessionDb, scope) {
  return new Promise((resolve) => {
    if (!sessionDb.objectStoreNames.contains(SESSION_STORE)) {
      resolve();
      return;
    }
    const tx = sessionDb.transaction(SESSION_STORE, 'readwrite');
    const store = tx.objectStore(SESSION_STORE);
    const getReq = store.get(DRAINED_SCOPES_KEY);
    getReq.onsuccess = () => {
      let list;
      try {
        const raw = getReq.result;
        list = typeof raw === 'string' ? JSON.parse(raw) : [];
      } catch {
        list = [];
      }
      if (!Array.isArray(list)) list = [];
      if (!list.includes(scope)) list.push(scope);
      store.put(JSON.stringify(list), DRAINED_SCOPES_KEY);
    };
    getReq.onerror = () => {
      console.error('[sw-replay] failed to read drained-scopes list', getReq.error);
      resolve();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => {
      console.error('[sw-replay] failed to append drained scope', scope, tx.error);
      resolve();
    };
    tx.onabort = () => resolve();
  });
}

/** All queued items, oldest first — same ordering rule as `queue.ts`'s `listQueued`. */
async function listItems(queueDb) {
  if (!queueDb.objectStoreNames.contains(QUEUE_STORE)) return [];
  const items = await reqToPromise(queueDb.transaction(QUEUE_STORE, 'readonly').objectStore(QUEUE_STORE).getAll());
  return items.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

/**
 * Claims `id` for `ttlMs`, mirroring `queue.ts`'s `claimQueued`: one
 * transaction, reads the current record, and only writes a fresh
 * `claimedUntil` (returning the stamped copy) when the item exists and is
 * not already claimed by a still-live stamp. Returns `null` otherwise.
 */
function claimItem(queueDb, id, ttlMs, ownerId) {
  return new Promise((resolve, reject) => {
    const tx = queueDb.transaction(QUEUE_STORE, 'readwrite');
    const store = tx.objectStore(QUEUE_STORE);
    const getReq = store.get(id);
    let claimed = null;
    getReq.onsuccess = () => {
      const existing = getReq.result;
      if (!existing || !ownerId || existing.ownerId !== ownerId) return;
      const now = Date.now();
      if (existing.claimedUntil && existing.claimedUntil > now) return;
      const stamped = Object.assign({}, existing, { claimedUntil: now + ttlMs });
      store.put(stamped);
      claimed = stamped;
    };
    getReq.onerror = () => reject(getReq.error);
    tx.oncomplete = () => resolve(claimed);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Mirrors `queue.ts`'s `releaseClaim`: strips `claimedUntil`. No-op if the item is gone. */
function releaseItem(queueDb, id, ownerId, claimedUntil) {
  return new Promise((resolve, reject) => {
    const tx = queueDb.transaction(QUEUE_STORE, 'readwrite');
    const store = tx.objectStore(QUEUE_STORE);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const existing = getReq.result;
      if (!existing || existing.ownerId !== ownerId || existing.claimedUntil !== claimedUntil) return;
      store.put(withoutClaim(existing));
    };
    getReq.onerror = () => reject(getReq.error);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Mirrors `queue.ts`'s `updateQueued`: read-current-then-write; a no-op
 * once the id is gone (deleted meanwhile). Resolves `true` when `fn`
 * actually produced a write.
 */
function updateItem(queueDb, id, fn) {
  return new Promise((resolve, reject) => {
    const tx = queueDb.transaction(QUEUE_STORE, 'readwrite');
    const store = tx.objectStore(QUEUE_STORE);
    const getReq = store.get(id);
    let wrote = false;
    getReq.onsuccess = () => {
      const existing = getReq.result;
      if (!existing) return; // deleted meanwhile — nothing to update.
      const next = fn(existing);
      if (next) {
        store.put(next);
        wrote = true;
      }
    };
    getReq.onerror = () => reject(getReq.error);
    tx.oncomplete = () => resolve(wrote);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Wraps a write-back `fn` (for `updateItem`) with an identity check —
 * mirrors `queue.ts`'s `guardStamp`. If the record's current
 * `claimedUntil` no longer equals the stamp this worker took when it
 * claimed the item, `fn` is skipped and the write becomes a no-op (logged
 * at `debug`, not an error).
 */
function guardStamp(id, expectedClaimedUntil, ownerId, fn) {
  return (current) => {
    if (current.ownerId !== ownerId || current.claimedUntil !== expectedClaimedUntil) {
      console.debug('[sw-replay] skip write-back for', id, '— claim stamp mismatch (record changed since this worker claimed it)');
      return null;
    }
    return fn(current);
  };
}

/**
 * Deletes a single item by id. When `expectedClaimedUntil` is given, ALSO
 * no-ops when the record's current `claimedUntil` no longer matches it —
 * mirrors `queue.ts`'s `removeQueued`. Resolves `true` when an item was
 * actually deleted.
 */
function deleteItem(queueDb, id, expectedClaimedUntil, ownerId) {
  return new Promise((resolve, reject) => {
    const tx = queueDb.transaction(QUEUE_STORE, 'readwrite');
    const store = tx.objectStore(QUEUE_STORE);
    let removed = false;
    if (expectedClaimedUntil === undefined) {
      store.delete(id);
      removed = true;
    } else {
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result;
        if (!existing) return; // already gone.
        if (existing.ownerId !== ownerId || existing.claimedUntil !== expectedClaimedUntil) {
          console.debug('[sw-replay] skip removing', id, '— claim stamp mismatch (record changed since this worker claimed it)');
          return;
        }
        store.delete(id);
        removed = true;
      };
      getReq.onerror = () => reject(getReq.error);
    }
    tx.oncomplete = () => resolve(removed);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function withoutClaim(item) {
  const next = Object.assign({}, item);
  delete next.claimedUntil;
  return next;
}

/** Mirrors src/lib/offline/conflict409.ts — keep the two in step. */
const RETRYABLE_409_CODES = ['SIGNATURE_PENDING'];
const SECTION_LOCKED_QUEUE_MESSAGE = 'Not saved — that part of the voucher was signed and is locked';
const WALKAROUND_INCOMPLETE_QUEUE_MESSAGE = 'Not signed — walk-around photos are missing. Open the voucher, take them and sign again';
const STAGE_INCOMPLETE_QUEUE_MESSAGE = 'Some answers in this stage are still missing — open the voucher, complete it and sign again';
const STAGE_WAITING_QUEUE_MESSAGE = "Waiting for this voucher's answers and readings to sync";
const FORM_RETIRED_MESSAGE = "This voucher was started on an old form and can't be continued. Start a new one.";
const SIGNATURES_MISSING_CODE = 'SIGNATURES_MISSING';
const SIGNATURES_WAITING_QUEUE_MESSAGE = 'Waiting for the voucher signatures to sync';
const SIGNATURES_MISSING_QUEUE_MESSAGE = 'Not submitted — sign the voucher first';
const OPEN_VOUCHER_UNSIGNED_CODE = 'OPEN_VOUCHER_UNSIGNED';
const OPEN_VOUCHER_UNSIGNED_QUEUE_MESSAGE = "The car's Open voucher isn't signed yet. Ask the office to void it if it was abandoned.";
const AGREEMENT_SIGN_KIND = 'agreement-sign';
const AGREEMENT_SIGNATURE_LOST_MESSAGE = 'The signature image never uploaded. Open the agreement and sign again.';
const SET_ASIDE_MESSAGE = {
  SECTION_LOCKED: SECTION_LOCKED_QUEUE_MESSAGE,
  WALKAROUND_INCOMPLETE: WALKAROUND_INCOMPLETE_QUEUE_MESSAGE,
  STAGE_INCOMPLETE: STAGE_INCOMPLETE_QUEUE_MESSAGE,
  FORM_RETIRED: FORM_RETIRED_MESSAGE,
  AGREEMENT_SIGN_REPLACED: 'The office replaced the agreement after it was signed. Ask the customer to sign the new one.',
  AGREEMENT_SIGN_VOIDED: 'The office voided this agreement.',
  AGREEMENT_SIGN_ALREADY_SIGNED: 'This agreement was already signed on another phone.',
  AGREEMENT_SIGN_NOT_OPEN_RENTAL: 'This visit can no longer take the agreement signature.',
};

async function read409Body(res) {
  try {
    const body = await res.clone().json();
    return body && typeof body === 'object' ? body : {};
  } catch {
    return {};
  }
}

/** Mirrors conflict409.ts's stalledPendingMessage. */
const SIGNATURE_PENDING_MAX_MS = 24 * 60 * 60 * 1000;
function stalledPendingMessage(item, predecessor, now) {
  const predecessorLost = Boolean(predecessor && predecessor.failed);
  const expired = now - (item.pendingSince || now) >= SIGNATURE_PENDING_MAX_MS;
  if (!predecessorLost && !expired) return null;
  if (item.kind === AGREEMENT_SIGN_KIND) return AGREEMENT_SIGNATURE_LOST_MESSAGE;
  return item.kind === 'voucher-generate'
    ? "Waiting for a signature that didn't sync"
    : "The signature photo didn't upload — open the voucher and sign again";
}

/** Mirrors conflict409.ts's stageSupplierPending: the voucher's draft or a condition save on it, still queued and not set aside. */
const VOUCHER_SIGN_URL = /^(.*\/api\/mobile\/voucher-forms\/[^/?#]+)\/sign$/;
function stageSupplierPending(item, queued) {
  if (item.kind !== 'voucher-sign') return false;
  const match = VOUCHER_SIGN_URL.exec(item.url);
  if (!match) return false;
  const voucher = match[1];
  return queued.some((other) =>
    other.id !== item.id && !other.failed && (
      (other.kind === 'voucher-draft' && other.url === voucher) ||
      (other.kind === 'vehicle-condition' && other.url.indexOf(voucher + '/conditions/') === 0)
    ));
}

/** Mirrors conflict409.ts's signPending: any other queued voucher sign, not set aside. */
function signPending(item, queued) {
  return queued.some((other) => other.id !== item.id && !other.failed && other.kind === 'voucher-sign');
}

/** Mirrors conflict409.ts's needsQueueFor409. */
function needsQueueFor409(body) {
  return body.code === 'STAGE_INCOMPLETE' || body.code === SIGNATURES_MISSING_CODE;
}

/** Mirrors conflict409.ts's setAsideMessage. */
function setAsideMessage(code, body) {
  if (code === SIGNATURES_MISSING_CODE || code === OPEN_VOUCHER_UNSIGNED_CODE) {
    const reason = typeof body.error === 'string' ? body.error.trim() : '';
    return reason || (code === OPEN_VOUCHER_UNSIGNED_CODE ? OPEN_VOUCHER_UNSIGNED_QUEUE_MESSAGE : SIGNATURES_MISSING_QUEUE_MESSAGE);
  }
  return Object.prototype.hasOwnProperty.call(SET_ASIDE_MESSAGE, code) ? SET_ASIDE_MESSAGE[code] : 'Conflict — changed elsewhere';
}

/** 'retry' (not yet — transient), 'wait' (a voucher sign's data, or a sign a Submit needs, still queued — transient), 'adopt' (take the server's id once), 'set-aside' (conflictOn409 conflict) or 'drop' (server-side dedupe). */
function classify409(item, body, queued) {
  const code = typeof body.code === 'string' ? body.code : '';
  if (RETRYABLE_409_CODES.indexOf(code) !== -1) return { action: 'retry' };
  if (code === 'STAGE_INCOMPLETE' && stageSupplierPending(item, queued || [])) return { action: 'wait', message: STAGE_WAITING_QUEUE_MESSAGE };
  if (code === SIGNATURES_MISSING_CODE && signPending(item, queued || [])) return { action: 'wait', message: SIGNATURES_WAITING_QUEUE_MESSAGE };
  const existingId = typeof body.existingId === 'string' && body.existingId ? body.existingId : null;
  const jsonBody = item.body !== null && typeof item.body === 'object' && !Array.isArray(item.body);
  if (code === 'ID_CONFLICT' && existingId && item.adoptExistingIdOnce && jsonBody) return { action: 'adopt', existingId };
  if (!(item.conflictOn409 || item.url === '/api/mobile/detailing-reports' || item.kind === 'voucher-generate')) return { action: 'drop' };
  return { action: 'set-aside', message: setAsideMessage(code, body) };
}

function recordAttempt(item, status, error) {
  return Object.assign({}, item, {
    attempts: (item.attempts || 0) + 1,
    lastStatus: status,
    lastError: String(error).slice(0, 200),
    lastAttemptAt: Date.now(),
  });
}

/** Mirrors queue.ts's predecessorBlocks: does `pred` still hold `waiter` back? */
function predecessorBlocks(pred, waiter, now) {
  if (!pred || pred.failed) return false;
  const tries = Math.max(pred.attempts || 0, pred.transientTries || 0);
  if (tries >= PREDECESSOR_MAX_TRIES) return false;
  return now - waiter.createdAt <= PREDECESSOR_MAX_WAIT_MS;
}

function isPermanentRejection(status) {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/** Mirrors src/lib/mobile/mileageRejection.ts — a non-negative whole km, else null. */
function kmOrNull(v) {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;
}

/** Mirrors mileageRejectionFromText: the 400 MILEAGE_BELOW_SERVICE details, or null. */
function mileageRejectionFromText(text) {
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== 'object' || body.code !== 'MILEAGE_BELOW_SERVICE') return null;
    return { code: 'MILEAGE_BELOW_SERVICE', currentKm: kmOrNull(body.currentMileage), floorKm: kmOrNull(body.floorKm) };
  } catch {
    return null;
  }
}

/** Mirrors mileageRejectionNotice (formatKm = en-SG grouping). */
function mileageRejectionNotice(r) {
  const km = (n) => n.toLocaleString('en-SG');
  const reading = r.currentKm != null ? 'Current mileage ' + km(r.currentKm) + ' km' : 'Current mileage';
  const floor = r.floorKm != null ? ' (' + km(r.floorKm) + ' km)' : '';
  return reading + ' is below the last service reading' + floor + '. Correct it and resubmit.';
}

/** Builds the `fetch` init for a queued item — mirrors `queue.ts`'s `buildRequestInit`, including the explicit photo-envelope `fileName` branch. */
function buildInit(item, token) {
  const headers = Object.assign({}, item.headers || {});
  if (token) headers.Authorization = 'Bearer ' + token;

  let body;
  const b = item.body;
  if (b == null) {
    body = undefined;
  } else if (b && typeof b === 'object' && b.blob instanceof Blob) {
    const form = new FormData();
    const fieldName = b.fieldName || 'file';
    if (b.fileName) {
      form.append(fieldName, b.blob, b.fileName);
    } else {
      form.append(fieldName, b.blob);
    }
    for (const key of Object.keys(b.fields || {})) form.append(key, b.fields[key]);
    body = form;
  } else if (b instanceof FormData || b instanceof Blob) {
    body = b;
  } else if (typeof b === 'string') {
    body = b;
    if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
  } else {
    body = JSON.stringify(b);
    if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
  }

  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(SYNC_TIMEOUT_MS)
      : undefined;

  return { method: item.method, headers, body, signal };
}

/**
 * Replays up to `MAX_ITEMS_PER_SYNC` queued items. Never throws — every
 * failure mode (no token, DB not ready, a per-item IndexedDB error) is
 * caught and treated as "nothing more to do this pass".
 *
 * @returns `{ incomplete }` — true when items remain beyond the cap, or the
 * batch stopped early on a network error; either way the caller should
 * re-register the sync tag for another pass.
 */
async function replay() {
  let sessionDb;
  let queueDb;
  try {
    try {
      sessionDb = await openDb(SESSION_DB, SESSION_DB_VERSION);
    } catch {
      return { incomplete: false }; // the page hasn't created its query-cache DB yet.
    }

    const token = await readToken(sessionDb).catch(() => null);
    const ownerId = ownerFromToken(token);
    if (!ownerId) return { incomplete: false }; // logged out — the page's own flush handles re-login recovery.

    try {
      queueDb = await openDb(QUEUE_DB, QUEUE_DB_VERSION);
    } catch {
      return { incomplete: false }; // the page hasn't created its queue DB yet.
    }

    const items = (await listItems(queueDb)).filter((item) => item.ownerId === ownerId);
    const batch = items.slice(0, MAX_ITEMS_PER_SYNC);
    let stoppedOnNetworkError = false;

    for (const snapshot of batch) {
      if (snapshot.failed) continue;
      if (snapshot.claimedUntil && snapshot.claimedUntil > Date.now()) continue; // held by the page or a concurrent sync.
      // Mirrors queue.ts: wait while the predecessor (e.g. a Depart before this Start) is still queued and not set aside.
      if (snapshot.waitsFor) {
        const pending = await listItems(queueDb)
          .then((all) => predecessorBlocks(
            all.find((item) => item.id === snapshot.waitsFor && item.ownerId === ownerId), snapshot, Date.now(),
          ))
          .catch(() => true);
        if (pending) continue;
      }

      // Held for SYNC_TIMEOUT_MS + CLAIM_GRACE_MS — margin so the write-back
      // below always has time to land before the stamp could naturally
      // expire (see the module doc). A worker killed mid-send just leaves
      // the item claimed until then — a bounded delay, not a bug.
      const claimed = await claimItem(queueDb, snapshot.id, SYNC_TIMEOUT_MS + CLAIM_GRACE_MS, ownerId).catch((err) => {
        console.error('[sw-replay] failed to claim item', snapshot.id, err);
        return null;
      });
      if (!claimed) continue;
      if (claimed.failed) {
        await releaseItem(queueDb, claimed.id, ownerId, claimed.claimedUntil).catch(() => undefined);
        continue;
      }

      if (await readToken(sessionDb) !== token) {
        await updateItem(queueDb, claimed.id, guardStamp(claimed.id, claimed.claimedUntil, ownerId, withoutClaim));
        break;
      }
      let res;
      try {
        res = await fetch(claimed.url, buildInit(claimed, token));
      } catch {
        stoppedOnNetworkError = true;
        // guardStamp: no-ops instead of touching a record this worker no
        // longer owns (see the module doc's identity-race paragraph).
        await updateItem(
          queueDb,
          claimed.id,
          guardStamp(claimed.id, claimed.claimedUntil, ownerId, (current) =>
            current.lastStatus === 0 ? withoutClaim(current) : withoutClaim(recordAttempt(current, 0, 'network')),
          ),
        ).catch((err) => console.error('[sw-replay] failed to record attempt', claimed.id, err));
        break;
      }

      // Mirrors queue.ts's queueFor409: only a STAGE_INCOMPLETE or SIGNATURES_MISSING needs the queue as it is now.
      const body409 = res.status === 409 ? await read409Body(res) : null;
      const queuedNow = body409 && needsQueueFor409(body409)
        ? await listItems(queueDb).then((all) => all.filter((item) => item.ownerId === ownerId)).catch(() => items)
        : [];
      const verdict = body409 ? classify409(claimed, body409, queuedNow) : null;
      if (verdict && verdict.action === 'adopt') {
        // Mirrors queue.ts: take the server's id once, retry on a later pass.
        await updateItem(
          queueDb,
          claimed.id,
          guardStamp(claimed.id, claimed.claimedUntil, ownerId, (current) => {
            const next = withoutClaim(recordAttempt(current, 409, "Adopted the server's id " + verdict.existingId));
            delete next.adoptExistingIdOnce;
            next.body = Object.assign({}, current.body, { id: verdict.existingId });
            return next;
          }),
        ).catch((err) => console.error('[sw-replay] failed to record attempt', claimed.id, err));
      } else if (verdict && verdict.action === 'set-aside') {
        const conflictMessage = verdict.message;
        // Mirrors queue.ts: the conflict's code (QueuedItem.lastCode) so /m/sync can offer Retry on a fixable one.
        const conflictCode = typeof body409.code === 'string' && body409.code ? { lastCode: body409.code.slice(0, 60) } : {};
        // Mirrors queue.ts's flushQueue: this item opted into optimistic-
        // concurrency semantics — a 409 means someone else changed the
        // record first, not "already applied". Set aside immediately, and
        // do NOT append the scope to the drained-scopes list — the write
        // did not land the way the caller intended.
        await updateItem(
          queueDb,
          claimed.id,
          guardStamp(claimed.id, claimed.claimedUntil, ownerId, (current) =>
            withoutClaim(Object.assign({}, recordAttempt(current, 409, conflictMessage), conflictCode, { failed: true })),
          ),
        ).catch((err) => console.error('[sw-replay] failed to record attempt', claimed.id, err));
      } else if (res.ok || (verdict && verdict.action === 'drop')) {
        // `expectedClaimedUntil` here is the SAME identity check, expressed
        // through deleteItem's own stamp param since there is no `fn` to
        // wrap for a plain delete.
        const removed = await deleteItem(queueDb, claimed.id, claimed.claimedUntil, ownerId).catch((err) => {
          console.error('[sw-replay] failed to remove sent item', claimed.id, err);
          return false;
        });
        if (removed && claimed.scope) await appendDrainedScope(sessionDb, { ownerId, scope: claimed.scope });
      } else if (verdict && verdict.action === 'retry') {
        // Mirrors queue.ts's recordPending: "not yet", unless the predecessor
        // was set aside or it has been pending 24 h — then set it aside.
        const predecessor = claimed.waitsFor
          ? await listItems(queueDb)
            .then((all) => all.find((item) => item.id === claimed.waitsFor && item.ownerId === ownerId))
            .catch(() => undefined)
          : undefined;
        await updateItem(
          queueDb,
          claimed.id,
          guardStamp(claimed.id, claimed.claimedUntil, ownerId, (current) => {
            const now = Date.now();
            const stalled = stalledPendingMessage(current, predecessor, now);
            const tried = Object.assign({}, current, {
              transientTries: (current.transientTries || 0) + 1,
              pendingSince: current.pendingSince || now,
            });
            if (stalled) return withoutClaim(Object.assign({}, recordAttempt(tried, 409, stalled), { failed: true }));
            return withoutClaim(recordAttempt(tried, 409, 'Waiting for the signature to sync'));
          }),
        ).catch((err) => console.error('[sw-replay] failed to record attempt', claimed.id, err));
      } else if (!(verdict && verdict.action === 'wait') && isPermanentRejection(res.status)) {
        const retries = (claimed.retries || 0) + 1;
        const text = await res.text().catch(() => '');
        const attention = res.status === 400 ? mileageRejectionFromText(text) : null;
        await updateItem(
          queueDb,
          claimed.id,
          guardStamp(claimed.id, claimed.claimedUntil, ownerId, (current) => {
            if (attention) {
              const flagged = recordAttempt(current, res.status, mileageRejectionNotice(attention));
              return withoutClaim(Object.assign({}, flagged, { retries, failed: true, needsAttention: attention }));
            }
            const next = recordAttempt(current, res.status, text);
            if (retries >= MAX_RETRIES) {
              console.warn('[sw-replay] item', claimed.id, 'rejected (' + res.status + ') after', retries, 'attempts; setting aside.');
              return withoutClaim(Object.assign({}, next, { retries, failed: true }));
            }
            return withoutClaim(Object.assign({}, next, { retries }));
          }),
        ).catch((err) => console.error('[sw-replay] failed to record attempt', claimed.id, err));
      } else {
        // 5xx / 429 / a voucher sign's `wait` — transient, kept for a later pass.
        const text = verdict && verdict.action === 'wait' ? verdict.message : await res.text().catch(() => '');
        await updateItem(
          queueDb,
          claimed.id,
          guardStamp(claimed.id, claimed.claimedUntil, ownerId, (current) => {
            const tried = Object.assign({}, current, { transientTries: (current.transientTries || 0) + 1 });
            if (current.lastStatus === res.status && current.lastError === text.slice(0, 200)) {
              return withoutClaim(tried); // byte-identical to the last recorded outcome — only the try count moves.
            }
            return withoutClaim(recordAttempt(tried, res.status, text));
          }),
        ).catch((err) => console.error('[sw-replay] failed to record attempt', claimed.id, err));
      }
    }

    return { incomplete: stoppedOnNetworkError || items.length > batch.length };
  } catch (err) {
    console.error('[sw-replay] replay failed', err);
    return { incomplete: false };
  } finally {
    if (queueDb) queueDb.close();
    if (sessionDb) sessionDb.close();
  }
}

// Exposed for src/lib/offline/swReplay.test.ts, which loads this file
// directly (outside a real service worker) and calls `replay()` without
// synthesizing a browser `sync` event.
self.__swReplay = { replay, SYNC_TAG, MAX_ITEMS_PER_SYNC, CLAIM_GRACE_MS };

// `self.addEventListener` does not exist under the plain-Node environment
// swReplay.test.ts loads this file in — guarded so the file remains loadable
// there without stubbing the whole EventTarget API.
if (typeof self.addEventListener === 'function') {
  self.addEventListener('sync', (event) => {
    if (event.tag !== SYNC_TAG) return;
    event.waitUntil(
      replay()
        .then(({ incomplete }) => {
          if (!incomplete) return undefined;
          // More to send, or we stopped on a network error — ask for another
          // sync event rather than looping here; if even the re-registration
          // fails, throw so Chrome falls back to its own retry schedule.
          return self.registration.sync.register(SYNC_TAG).catch(() => {
            throw new Error('replay incomplete');
          });
        })
        .catch((err) => {
          console.error('[sw-replay] background replay failed', err);
          throw err;
        }),
    );
  });
}
