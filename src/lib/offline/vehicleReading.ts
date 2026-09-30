/**
 * Send a replacement vehicle's dashboard check (HANDOVER / RETURN) now, or
 * queue it for replay. The dashboard photo is uploaded right after by the
 * caller, tagged with `reading.clientReadingId` — the queue replays in
 * creation order, so offline the reading lands before its photo; the server
 * joins the two either way.
 *
 * The id is deterministic per job + checkpoint, so a second capture while
 * offline replaces the queued one instead of stacking.
 */
import { ownerScopedKey } from '@/lib/mobile/sessionOwner';
import { MobileApiError } from '@/lib/mobile/client';
import type { ReadingInput } from '@/lib/vehicleReadings';
import { submitOrQueue } from './submitOrQueue';

export const VEHICLE_READING_KIND = 'vehicle-reading';

export function vehicleReadingQueueId(assignmentId: string, checkpoint: 'HANDOVER' | 'RETURN'): string {
  return ownerScopedKey(`${assignmentId}:reading:${checkpoint}`);
}

export async function submitReplacementReadingOrQueue(
  assignmentId: string,
  checkpoint: 'HANDOVER' | 'RETURN',
  reading: ReadingInput,
): Promise<'sent' | 'queued'> {
  const outcome = await submitOrQueue({
    id: vehicleReadingQueueId(assignmentId, checkpoint),
    url: `/api/mobile/assignments/${encodeURIComponent(assignmentId)}/vehicle-reading`,
    body: { role: 'REPLACEMENT', checkpoint, reading },
    kind: VEHICLE_READING_KIND,
  });
  if (outcome.status === 'conflict') {
    throw new MobileApiError('This job has no replacement vehicle', 409);
  }
  return outcome.status === 'queued' ? 'queued' : 'sent';
}
