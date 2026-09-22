/**
 * Stable client ids for idempotent mobile submits (Module G — phase 2a/2b).
 *
 * `clientReportId` / `clientClaimId` are the server's dedupe keys. Minting one
 * per React mount (`useState(() => genId())`) breaks the moment Android kills
 * the tab after an offline submit: the remount mints a NEW id, a second submit
 * enqueues a second item, and the server creates two records. Persisting the
 * id per logical scope in localStorage closes that hole — see
 * `useStableClientId.ts` for the React hook that wraps this.
 *
 * This module is intentionally React-free (queue.ts, which is also
 * React-free, imports `clearStableClientId` to clear a scope once a queued
 * item actually drains — see `flushQueue`).
 *
 * Scope conventions:
 *  - `breakdown:<assignmentId>` / `detailing:<assignmentId>` — kept until the
 *    submit is SENT, either live (the form clears it directly) or via a later
 *    queue drain (`flushQueue` clears it using the queued item's `scope`).
 *  - `claim:new` — cleared on ANY outcome so the next claim gets a fresh id.
 *
 * Every persisted value also carries the epoch millis it was minted at
 * (`ts`), so an id can expire (`ttlMs`) rather than living forever: a job
 * scope surviving days across shifts is fine, but a claim scope surviving an
 * hour would risk deduping a genuinely new claim onto an old record. A
 * module-level sweep runs once per page load to drop expired entries and cap
 * the total count, so an id that is NEVER cleared (e.g. the runner abandons
 * the form entirely) can't accumulate forever in localStorage.
 *
 * Caveat (accepted, carry-forward): the {@link DEFAULT_CLIENT_ID_TTL_MS}
 * ceiling can still re-mint an id out from under a write that is old enough
 * to be queued past it — e.g. a report set aside for days by
 * `isPermanentRejection` and only retried after `retryAuthRejected`.
 * IDs are partitioned by JWT owner and survive logout, but ordinary TTL
 * expiry still applies.
 */

import { currentOwnerId } from '@/lib/mobile/sessionOwner';
import { genId } from '@/lib/mobile/client';

const PREFIX = 'fleetops_client_id:';

/**
 * Default TTL for a persisted client id: long enough to survive Android
 * killing the tab mid-offline-queue across a shift, short enough that an
 * ancient, never-sent id eventually stops deduping against a ghost record.
 */
export const DEFAULT_CLIENT_ID_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Claim ids only need to survive a crash DURING a submit (photo upload then
 * claim POST, one synchronous flow) — a much shorter TTL than job forms,
 * which can legitimately sit half-filled for a whole shift.
 */
export const CLAIM_CLIENT_ID_TTL_MS = 15 * 60 * 1000;

/**
 * Cap on how many scoped ids one device keeps. Bounds unbounded growth from a
 * runner opening many different assignment ids over months without every
 * scope being cleared (e.g. an abandoned form).
 */
const MAX_CLIENT_IDS = 50;

interface StoredClientId {
  id: string;
  ts: number;
}

export function stableClientIdKey(scope: string, ownerId = currentOwnerId()): string {
  return `${PREFIX}${ownerId ? `${encodeURIComponent(ownerId)}:` : 'unowned:'}${scope}`;
}

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function parseStored(raw: string | null | undefined): StoredClientId | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as StoredClientId).id === 'string' &&
      typeof (parsed as StoredClientId).ts === 'number'
    ) {
      return parsed as StoredClientId;
    }
    return null;
  } catch {
    return null;
  }
}

/** A blank scope, or one built from an undefined/null id (a caller bug), still works but is worth a warning. */
function warnIfSuspiciousScope(scope: string): void {
  if (!scope || scope.endsWith(':undefined') || scope.endsWith(':null')) {
    console.warn('[client id] suspicious scope', scope);
  }
}

let swept = false;

/**
 * One-time-per-page-load housekeeping, run from the first `getStableClientId`
 * call: drop entries older than {@link DEFAULT_CLIENT_ID_TTL_MS} (using each
 * entry's OWN `ts`, regardless of the TTL the caller that created it uses —
 * this is a hard ceiling, not the per-scope TTL) and, if more than
 * {@link MAX_CLIENT_IDS} remain, trim the oldest down to that cap. Never
 * throws — a sweep failure must not block minting or reading an id.
 */
function sweepOnce(store: Storage): void {
  if (swept) return;
  swept = true;
  try {
    const now = Date.now();
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key && key.startsWith(PREFIX)) keys.push(key);
    }

    const alive: { key: string; ts: number }[] = [];
    for (const key of keys) {
      const parsed = parseStored(store.getItem(key));
      if (!parsed || now - parsed.ts > DEFAULT_CLIENT_ID_TTL_MS) {
        store.removeItem(key);
        continue;
      }
      alive.push({ key, ts: parsed.ts });
    }

    if (alive.length > MAX_CLIENT_IDS) {
      alive
        .sort((a, b) => a.ts - b.ts)
        .slice(0, alive.length - MAX_CLIENT_IDS)
        .forEach((entry) => store.removeItem(entry.key));
    }
  } catch (err) {
    console.warn('[client id] sweep failed', err);
  }
}

/**
 * Returns the persisted id for `scope`, minting and storing one if absent,
 * unparsable, or older than `ttlMs` (defaults to {@link DEFAULT_CLIENT_ID_TTL_MS}
 * — pass {@link CLAIM_CLIENT_ID_TTL_MS} for the claim form).
 */
export function getStableClientId(
  scope: string,
  ttlMs: number = DEFAULT_CLIENT_ID_TTL_MS,
): string {
  warnIfSuspiciousScope(scope);
  const store = storage();
  if (store) sweepOnce(store);

  const key = stableClientIdKey(scope);
  try {
    const existing = parseStored(store?.getItem(key));
    if (existing && Date.now() - existing.ts <= ttlMs) return existing.id;
  } catch {
    // unreadable storage — mint a fresh id below
  }

  const fresh: StoredClientId = { id: genId(), ts: Date.now() };
  try {
    store?.setItem(key, JSON.stringify(fresh));
  } catch (err) {
    console.warn('[client id] could not persist id for', scope, err);
  }
  return fresh.id;
}

/** Forget the id for `scope` so the next `getStableClientId` mints a new one. */
export function clearStableClientId(scope: string, ownerId = currentOwnerId()): void {
  try {
    storage()?.removeItem(stableClientIdKey(scope, ownerId));
  } catch (err) {
    console.warn('[client id] could not clear id for', scope, err);
  }
}

/**
 * Remove every persisted client id, except those in `keep` (matched by
 * scope, not by storage key), for the current owner only. Pass the scopes of
 * any write still sitting in the offline queue (see `auth.tsx`'s `logout`)
 * so logging out mid-queue-drain can't mint a fresh id for a scope whose
 * write the queue is still going to send, which would let a duplicate
 * submit through once the runner reopens that same job.
 */
export function clearAllStableClientIds(keep?: ReadonlySet<string>): void {
  const store = storage();
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key && key.startsWith(PREFIX)) keys.push(key);
    }
    const ownerId = currentOwnerId();
    const ownerPrefix = `${PREFIX}${ownerId ? `${encodeURIComponent(ownerId)}:` : 'unowned:'}`;
    for (const key of keys) {
      if (!key.startsWith(ownerPrefix)) continue;
      const scope = key.slice(ownerPrefix.length);
      if (keep?.has(scope)) continue;
      store.removeItem(key);
    }
  } catch (err) {
    console.warn('[client id] could not clear all ids', err);
  }
}
