import { db } from '@/server/db';

/**
 * Active-workshop-job lookup shared by every path that opens a workshop job
 * (Workshop check-in, breakdown "send to workshop", detailing send_to_workshop
 * sync).
 *
 * Rule: a vehicle has at most ONE active (non-terminal) workshop job, whatever
 * the workshop. A vehicle is physically in one place; its single current
 * vehicle status carries one workshopName; the Fleet Workshop cell
 * (api/fleet/route.ts) and the Accidents "In Workshop" side effect already
 * treat the active job per vehicle; and a planned onward visit is recorded on
 * the job's `nextWorkshopJob`, not as a second concurrent job. Deduping on
 * (vehicle, exact workshop_name) let near-identical names ("WS-A" vs "ws-a ")
 * or a changed workshop open a second live job (PD2784Y twice on /workshop).
 * Per-vehicle dedupe makes workshop-name normalisation unnecessary.
 */
export const WORKSHOP_TERMINAL_STATUSES = ['COMPLETED', 'CANCELLED'] as const;

export type ActiveWorkshopJob = {
  id: string;
  jobId: string | null;
  status: string;
  workshopName: string;
};

/** Newest non-terminal workshop job for the vehicle, or null. */
export async function findActiveWorkshopJob(vehicleId: string): Promise<ActiveWorkshopJob | null> {
  return db.workshopJob.findFirst({
    where: { vehicleId, status: { notIn: [...WORKSHOP_TERMINAL_STATUSES] } },
    orderBy: { checkedInAt: 'desc' },
    select: { id: true, jobId: true, status: true, workshopName: true },
  });
}
