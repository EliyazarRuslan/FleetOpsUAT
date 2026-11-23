/**
 * Send a mid-visit dashboard check now, or queue it for replay:
 *  - replacement HANDOVER / RETURN
 *  - customer vehicle COLLECTED (the CCR took the customer vehicle after a
 *    Start that read the replacement) / RETURN (the CCR hands it back)
 * The dashboard photo is uploaded right after by the caller, tagged with
 * `reading.clientReadingId` — the queue replays in creation order, so offline
 * the reading lands before its photo; the server joins the two either way.
 *
 * The id is deterministic per job + role + checkpoint, so a second capture
 * while offline replaces the queued one instead of stacking.
 */
import { ownerScopedKey } from '@/lib/mobile/sessionOwner';
import { MobileApiError } from '@/lib/mobile/client';
import type { ReadingInput } from '@/lib/vehicleReadings';
import { submitOrQueue } from './submitOrQueue';

export const VEHICLE_READING_KIND = 'vehicle-reading';

export type ReplacementCheckpoint = 'HANDOVER' | 'RETURN';
export type CustomerCheckpoint = 'COLLECTED' | 'RETURN';
export type MidVisitReading =
  | { role: 'REPLACEMENT'; checkpoint: ReplacementCheckpoint }
  /** `visitSeq` is captured on the device: a queued reading must land on the
   *  visit it was taken for, not whichever pair is outstanding at replay. */
  | { role: 'USER'; checkpoint: CustomerCheckpoint; visitSeq: number | null };

export function vehicleReadingQueueId(assignmentId: string, which: MidVisitReading): string {
  // Replacement ids keep their pre-COLLECTED shape so a queued item from an
  // older app version is still replaced, not duplicated.
  if (which.role === 'USER') return ownerScopedKey(`${assignmentId}:reading:USER:${which.checkpoint}:${which.visitSeq ?? 0}`);
  return ownerScopedKey(`${assignmentId}:reading:${which.checkpoint}`);
}

export async function submitReadingOrQueue(
  assignmentId: string,
  which: MidVisitReading,
  reading: ReadingInput,
): Promise<'sent' | 'queued'> {
  const outcome = await submitOrQueue({
    id: vehicleReadingQueueId(assignmentId, which),
    url: `/api/mobile/assignments/${encodeURIComponent(assignmentId)}/vehicle-reading`,
    body: { ...which, reading },
    kind: VEHICLE_READING_KIND,
  });
  if (outcome.status === 'conflict') {
    throw new MobileApiError('This job has no replacement vehicle', 409);
  }
  return outcome.status === 'queued' ? 'queued' : 'sent';
}

export function submitReplacementReadingOrQueue(
  assignmentId: string,
  checkpoint: ReplacementCheckpoint,
  reading: ReadingInput,
): Promise<'sent' | 'queued'> {
  return submitReadingOrQueue(assignmentId, { role: 'REPLACEMENT', checkpoint }, reading);
}

export function submitCustomerReadingOrQueue(
  assignmentId: string,
  checkpoint: CustomerCheckpoint,
  reading: ReadingInput,
  visitSeq: number | null,
): Promise<'sent' | 'queued'> {
  return submitReadingOrQueue(assignmentId, { role: 'USER', checkpoint, visitSeq }, reading);
}
