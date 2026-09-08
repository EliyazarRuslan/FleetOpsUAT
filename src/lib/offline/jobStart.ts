/**
 * Start a mobile job (check-in → start) now, or queue both for replay.
 *
 * Both server endpoints are state-idempotent, so a replay is safe:
 *  - POST …/check-in  flips the job to IN_PROGRESS and fills `pick_up_by`
 *    only when blank (it also appends a "Checked in" timeline event — a
 *    replay after a LOST response can duplicate that one event; same class
 *    as today's Start re-press, accepted).
 *  - POST …/start     stamps the attender, the job clock only when blank,
 *    and `startedAt` on the caller's first un-started visit only.
 *
 * Ordering: if the check-in had to be queued, the start is FORCE-queued
 * behind it (never sent live) — `flushQueue` replays in `createdAt` order
 * and stops at the first network error, so the server always sees
 * check-in before start, and both before any Save/Submit queued later.
 *
 * Ids are deterministic per job (and per visit for start) — re-queueing the
 * same id overwrites the body and moves it to the tail (documented
 * `submitOrQueue` behaviour), so two offline Start taps still yield exactly
 * one check-in + one start. No server dedupe exists for these ids; they only
 * dedupe the queue.
 */

import { submitOrQueue } from './submitOrQueue';

export const CHECK_IN_KIND = 'job-check-in';
export const START_KIND = 'job-start';

export interface StartJobResponse {
  attendedBy: string;
  detailDate?: string;
  startTime?: string;
  visitStarted?: boolean;
}

export type StartJobOutcome = { status: 'sent'; data: StartJobResponse } | { status: 'queued' };

export function checkInQueueId(assignmentId: string): string {
  return `${assignmentId}:check-in`;
}

export function startQueueId(assignmentId: string, visitKey?: string): string {
  return visitKey ? `${assignmentId}:start:${visitKey}` : `${assignmentId}:start`;
}

/** Check in to a job; `'queued'` when the write was parked for replay. */
export async function checkInOrQueue(assignmentId: string): Promise<'sent' | 'queued'> {
  const outcome = await submitOrQueue({
    id: checkInQueueId(assignmentId),
    url: `/api/mobile/assignments/${encodeURIComponent(assignmentId)}/check-in`,
    body: {},
    kind: CHECK_IN_KIND,
  });
  // 'conflict' is unreachable without conflictOn409 — narrow it to 'sent'.
  return outcome.status === 'queued' ? 'queued' : 'sent';
}

/**
 * Check in, then start. `visitKey` (e.g. the outstanding pair's index)
 * scopes the start id so a second visit started offline before the first
 * replayed does not overwrite it in the queue.
 */
export async function startJobOrQueue(
  assignmentId: string,
  opts: { visitKey?: string } = {},
): Promise<StartJobOutcome> {
  const checkIn = await checkInOrQueue(assignmentId);
  const outcome = await submitOrQueue<StartJobResponse>({
    id: startQueueId(assignmentId, opts.visitKey),
    url: `/api/mobile/assignments/${encodeURIComponent(assignmentId)}/start`,
    body: {},
    kind: START_KIND,
    ...(checkIn === 'queued' ? { forceQueue: true } : {}),
  });
  if (outcome.status === 'queued') return { status: 'queued' };
  if (outcome.status === 'conflict') return { status: 'queued' }; // unreachable: no conflictOn409
  return { status: 'sent', data: outcome.data };
}
