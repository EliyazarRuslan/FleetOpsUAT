'use client';

/**
 * Stable client ids for idempotent mobile submits (Module G — phase 2a).
 *
 * `clientReportId` / `clientClaimId` are the server's dedupe keys. Minting one
 * per React mount (`useState(() => genId())`) breaks the moment Android kills
 * the tab after an offline submit: the remount mints a NEW id, a second submit
 * enqueues a second item, and the server creates two records. Persisting the
 * id per logical scope in localStorage closes that hole.
 *
 * Scope conventions:
 *  - `breakdown:<assignmentId>` / `detailing:<assignmentId>` — kept until the
 *    submit is SENT (a queued submit keeps it so a later attempt dedupes).
 *  - `claim:new` — cleared on ANY outcome so the next claim gets a fresh id.
 */

import { useState } from 'react';
import { genId } from '@/lib/mobile/client';

const PREFIX = 'fleetops_client_id:';

export function stableClientIdKey(scope: string): string {
  return `${PREFIX}${scope}`;
}

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Returns the persisted id for `scope`, minting and storing one if absent. */
export function getStableClientId(scope: string): string {
  const store = storage();
  const key = stableClientIdKey(scope);
  try {
    const existing = store?.getItem(key);
    if (existing) return existing;
  } catch {
    // unreadable storage — mint a fresh id below
  }
  const fresh = genId();
  try {
    store?.setItem(key, fresh);
  } catch (err) {
    console.warn('[client id] could not persist id for', scope, err);
  }
  return fresh;
}

/** Forget the id for `scope` so the next `getStableClientId` mints a new one. */
export function clearStableClientId(scope: string): void {
  try {
    storage()?.removeItem(stableClientIdKey(scope));
  } catch (err) {
    console.warn('[client id] could not clear id for', scope, err);
  }
}

/** React convenience: stable for the component's lifetime AND across remounts. */
export function useStableClientId(scope: string): string {
  const [id] = useState(() => getStableClientId(scope));
  return id;
}
