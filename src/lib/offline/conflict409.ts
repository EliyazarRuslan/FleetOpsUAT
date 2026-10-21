/**
 * What a replayed 409 means for a queued item (queue.ts `flushQueue`; mirrored
 * by hand in public/sw-replay.js — keep the two in step).
 *
 *  - `retry`     the server is waiting on something still in the queue
 *                (SIGNATURE_PENDING: the signature PNG, or the signs a queued
 *                generate needs) — transient, back off and try again; never
 *                set aside, never dropped.
 *  - `adopt`     ID_CONFLICT with `existingId` on an `adoptExistingIdOnce`
 *                item: rewrite `body.id` to the server's id and retry.
 *  - `set-aside` an optimistic-concurrency conflict (`conflictOn409` items):
 *                park as failed for /m/sync with a readable reason.
 *  - `drop`      today's meaning for every other item: server-side dedupe.
 *
 * Reads the body from a clone, so the caller can still read the original.
 */
import type { QueuedItem } from './queue';

/** 409 codes that mean "not yet" rather than "no". */
export const RETRYABLE_409_CODES: ReadonlySet<string> = new Set(['SIGNATURE_PENDING']);

/** The sync-screen line for a set-aside 409 — specific for a signed (locked) voucher leg. */
export const SECTION_LOCKED_QUEUE_MESSAGE = 'Not saved — that part of the voucher was signed and is locked';
export const GENERIC_CONFLICT_MESSAGE = 'Conflict — changed elsewhere';

export type Conflict409 =
  | { action: 'retry' }
  | { action: 'adopt'; existingId: string }
  | { action: 'set-aside'; message: string }
  | { action: 'drop' };

/** The 409 body's `code`/`error`/`existingId`, or {} for a missing / non-JSON body. Never throws. */
export async function read409Body(response: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await response.clone().json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function optsIntoConflicts(item: QueuedItem): boolean {
  return Boolean(item.conflictOn409) || item.url === '/api/mobile/detailing-reports';
}

export function classify409(item: QueuedItem, body: Record<string, unknown>): Conflict409 {
  const code = typeof body.code === 'string' ? body.code : '';
  if (RETRYABLE_409_CODES.has(code)) return { action: 'retry' };
  const existingId = typeof body.existingId === 'string' && body.existingId ? body.existingId : null;
  const jsonBody = item.body !== null && typeof item.body === 'object' && !Array.isArray(item.body);
  if (code === 'ID_CONFLICT' && existingId && item.adoptExistingIdOnce && jsonBody) return { action: 'adopt', existingId };
  if (!optsIntoConflicts(item)) return { action: 'drop' };
  return { action: 'set-aside', message: code === 'SECTION_LOCKED' ? SECTION_LOCKED_QUEUE_MESSAGE : GENERIC_CONFLICT_MESSAGE };
}
