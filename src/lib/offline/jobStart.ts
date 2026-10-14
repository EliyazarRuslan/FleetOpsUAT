/**
 * Start a mobile job (check-in → start) now, or queue both for replay.
 *
 * Both server endpoints are state-idempotent, so a replay is safe:
 *  - POST …/check-in  flips the job to IN_PROGRESS only while status is still
 *    blank/PENDING/IN_PROGRESS (never clobbers WORKSHOP / READY_RETURN /
 *    COMPLETED) and fills `pick_up_by` only when blank (it also appends a
 *    "Checked in" timeline event — a replay after a LOST response can
 *    duplicate that one event, and can also bump `fc_runner_tokens.submissions`
 *    by one; same accepted class as today's Start re-press).
 *  - POST …/start     stamps the attender, the job clock only when blank,
 *    and `startedAt` on the caller's first un-started visit only — unless
 *    a replacement decision is still pending (see below).
 *
 * Ordering: if the check-in had to be queued, the start is FORCE-queued
 * behind it (never sent live) — `flushQueue` attempts queued items in
 * `createdAt` order and a network failure halts the whole replay pass, so
 * check-in is always attempted before start on every pass, and both
 * before any Save/Submit queued later. A check-in skipped for a reason
 * OTHER than a network failure — claimed by the other replayer, still
 * inside its backoff window, or set aside `failed` from an earlier
 * conflict — does NOT hold start back; `flushQueue` simply moves on to
 * the next item. That's acceptable because the start route does not
 * depend on IN_PROGRESS: the only visible effect is MOBILE_STARTED
 * landing ahead of "Checked in" in the CCE timeline.
 *
 * Start's 409 is NOT a dedupe signal — it means REPLACEMENT_DECISION_PENDING
 * (see `src/app/api/mobile/assignments/[id]/start/route.ts`): the CCE has
 * not yet set Yes/No on a needed replacement vehicle. The start submit
 * therefore sets `conflictOn409: true`, both live and queued:
 *  - LIVE: a 409 resolves to `{ status: 'conflict' }`, which this module
 *    turns into a thrown `MobileApiError('…', 409)` carrying the same
 *    message the server sends today.
 *  - QUEUED: `flushQueue`/the worker set the item aside `failed` instead
 *    of deleting it as an ordinary dedupe 409 would be — see `queue.ts`'s
 *    `QueuedItem.conflictOn409` doc — so a replayed start is never
 *    silently dropped; it still shows up on `/m/sync` for the driver to
 *    retry once the CCE decides.
 *
 * Ids are deterministic per job (and per visit for start) — re-queueing the
 * same id overwrites the body and moves it to the tail (documented
 * `submitOrQueue` behaviour), so two offline Start taps still yield exactly
 * one check-in + one start. No server dedupe exists for these ids; they only
 * dedupe the queue.
 */

import { ownerScopedKey } from '@/lib/mobile/sessionOwner';
import type { ReadingInput, ReadingRole } from '@/lib/vehicleReadings';
import { MobileApiError } from '@/lib/mobile/client';
import { submitOrQueue } from './submitOrQueue';
import { departIsQueued, departQueueId } from './jobDepart';

export const CHECK_IN_KIND = 'job-check-in';
export const START_KIND = 'job-start';

export interface StartJobResponse {
  attendedBy: string;
  detailDate?: string;
  startTime?: string;
  visitStarted?: boolean;
  currentMileage?: number;
}

export type StartJobOutcome = { status: 'sent'; data: StartJobResponse } | { status: 'queued' };

/**
 * Both ids below can land in the offline queue with the SAME `createdAt`
 * millisecond in the force-queue path — the `createdAt` index is non-unique
 * (see `queue.ts`), so a tie resolves by primary key (`id`), and
 * `'…:check-in'` sorts before `'…:start'` lexicographically. Keep the
 * prefixes in that order if either ever changes.
 */
export function checkInQueueId(assignmentId: string): string {
  return ownerScopedKey(`${assignmentId}:check-in`);
}

export function startQueueId(assignmentId: string, visitKey?: string): string {
  return ownerScopedKey(visitKey ? `${assignmentId}:start:${visitKey}` : `${assignmentId}:start`);
}

/** Check in to a job; `'queued'` when the write was parked for replay. */
export async function checkInOrQueue(assignmentId: string): Promise<'sent' | 'queued'> {
  const outcome = await submitOrQueue({
    id: checkInQueueId(assignmentId),
    url: `/api/mobile/assignments/${encodeURIComponent(assignmentId)}/check-in`,
    body: {},
    kind: CHECK_IN_KIND,
  });
  if (outcome.status === 'conflict') {
    // Unreachable in practice — the check-in route never returns 409, so
    // this submit never sets `conflictOn409` — but `SubmitOutcome` carries
    // the variant regardless, so this narrows the type and gives a clear
    // failure if that assumption is ever wrong.
    throw new MobileApiError('Check-in rejected (409)', 409);
  }
  return outcome.status === 'queued' ? 'queued' : 'sent';
}

/**
 * Check in, then start. `visitKey` (the outstanding pair's stable `seq`)
 * scopes the start id so a second visit started offline before the first
 * replayed does not overwrite it in the queue. `currentMileage` (the Start
 * sheet's odometer reading) rides in the start body, so a queued start
 * replays it too; omitted for recovery-lane starts.
 */
export async function startJobOrQueue(
  assignmentId: string,
  opts: { visitKey?: string; currentMileage?: number; reading?: ReadingInput; readingRole?: ReadingRole } = {},
): Promise<StartJobOutcome> {
  const checkIn = await checkInOrQueue(assignmentId);
  // A Depart parked offline must replay before this Start (Early Job R3).
  const departQueued = await departIsQueued(assignmentId, opts.visitKey);
  const outcome = await submitOrQueue<StartJobResponse>({
    id: startQueueId(assignmentId, opts.visitKey),
    url: `/api/mobile/assignments/${encodeURIComponent(assignmentId)}/start`,
    body: {
      ...(opts.currentMileage != null ? { currentMileage: opts.currentMileage } : {}),
      // The dashboard check (mileage + fuel/EV) and which vehicle it reads —
      // customer (USER, default) or the replacement; its photo uploads
      // separately, tagged with reading.clientReadingId.
      ...(opts.reading ? { reading: opts.reading } : {}),
      ...(opts.reading && opts.readingRole ? { readingRole: opts.readingRole } : {}),
    },
    kind: START_KIND,
    conflictOn409: true,
    ...(checkIn === 'queued' || departQueued ? { forceQueue: true } : {}),
    // …and never overtakes it, even while the Depart sits in 5xx backoff.
    ...(departQueued ? { waitsFor: departQueueId(assignmentId, opts.visitKey) } : {}),
  });
  if (outcome.status === 'queued') return { status: 'queued' };
  if (outcome.status === 'conflict') {
    // A LIVE 409 here means REPLACEMENT_DECISION_PENDING (see the module
    // doc) — surface the same message the server sends today rather than
    // treating it as an ordinary error.
    throw new MobileApiError('Replacement decision pending — the CCE must set Yes/No before the job can start', 409);
  }
  return { status: 'sent', data: outcome.data };
}
