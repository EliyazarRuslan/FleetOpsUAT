/**
 * Depart now, or queue it with the TAP time (Early Job $25, spec 2026-10-14).
 *
 * The server clock decides ON_TIME / LATE (resolveDepartInstant). A LIVE tap
 * therefore sends `{}`; only a QUEUED tap carries `tappedAt`, which the
 * server keeps as the phone's reported time for Traffic (`departReportedAt`)
 * and never pays on. Offline → force-queued with `tappedAt` straight away; a
 * live attempt that falls back to the queue (dead link / timeout) is
 * re-queued under the same id with `tappedAt` (same-id enqueue overwrites the
 * body). In the short gap before that overwrite a flush could replay `{}` —
 * harmless: the server settles on its own clock either way, Traffic just
 * would not see the phone time.
 *
 * The route is replay-idempotent (a second Depart on the same visit returns
 * the first stamp), so a LOST response that re-queues is harmless. Its 409s
 * (already started / window not open) mean the Depart was NOT recorded: the
 * queued copy sets `conflictOn409` so a replayed 409 is set aside on /m/sync
 * ("Depart not recorded — tell Traffic"); a live 409 throws with the
 * server's message. Start checks `departIsQueued`, force-queues behind it
 * and sets `waitsFor` so a Depart in 5xx backoff still replays first.
 */
import { ownerScopedKey } from '@/lib/mobile/sessionOwner';
import { MobileApiError } from '@/lib/mobile/client';
import type { EarlyJobState } from '@/lib/claims/earlyStart';
import { listQueued } from './queue';
import { submitOrQueue, type SubmitOrQueueInput } from './submitOrQueue';

export const DEPART_KIND = 'job-depart';

export interface DepartResponse {
  departedAt: string;
  state: EarlyJobState;
  outcome: 'ON_TIME' | 'LATE' | 'NO_EFFECT';
  capReached: boolean;
}

export type DepartOutcome = { status: 'sent'; data: DepartResponse } | { status: 'queued'; tappedAt: string };

export function departQueueId(assignmentId: string, visitKey?: string): string {
  return ownerScopedKey(visitKey ? `${assignmentId}:depart:${visitKey}` : `${assignmentId}:depart`);
}

const isBrowserOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

export async function departOrQueue(
  assignmentId: string,
  opts: { visitKey?: string; now?: Date } = {},
): Promise<DepartOutcome> {
  const tappedAt = (opts.now ?? new Date()).toISOString();
  const base: Omit<SubmitOrQueueInput, 'body'> = {
    id: departQueueId(assignmentId, opts.visitKey),
    url: `/api/mobile/assignments/${encodeURIComponent(assignmentId)}/depart`,
    kind: DEPART_KIND,
  };
  const queueWithTapTime = async (): Promise<DepartOutcome> => {
    // conflictOn409 on the QUEUED copy only: a replayed 409 (already
    // started / window not open) is set aside on /m/sync instead of being
    // dropped as a dedupe. A live 409 still throws with the server's message.
    await submitOrQueue<DepartResponse>({ ...base, body: { tappedAt }, forceQueue: true, conflictOn409: true });
    return { status: 'queued', tappedAt };
  };
  if (isBrowserOffline()) return queueWithTapTime();
  const outcome = await submitOrQueue<DepartResponse>({ ...base, body: {} });
  if (outcome.status === 'queued') return queueWithTapTime();
  // Unreachable — this submit never sets conflictOn409 — but it narrows the type.
  if (outcome.status === 'conflict') throw new MobileApiError('Depart rejected (409)', 409);
  return { status: 'sent', data: outcome.data };
}

/** A Depart for this visit is parked in the offline queue. */
export async function departIsQueued(assignmentId: string, visitKey?: string): Promise<boolean> {
  const id = departQueueId(assignmentId, visitKey);
  try {
    return (await listQueued()).some((item) => item.id === id);
  } catch (err) {
    console.error('[jobDepart] queue lookup failed:', err);
    return false;
  }
}
