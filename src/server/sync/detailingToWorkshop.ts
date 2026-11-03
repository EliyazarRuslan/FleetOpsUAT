import { db } from '@/server/db';
import { getPool, sql } from '@/lib/db';
import { findActiveWorkshopJob } from '@/server/workshop/findActiveWorkshopJob';

/**
 * Sync a single detailing job's `send_to_workshop` value into Workshop module.
 *
 * Dedupe rule: one active Workshop job per vehicle (see findActiveWorkshopJob).
 * - If the vehicle has an active (non-terminal) workshop job — at any workshop —
 *   point its jobId link at this detailing row; do NOT create a duplicate. A
 *   different workshop name on the detailing row does not rename the live job
 *   (it may be mid-repair/quoted); the workshop team moves it explicitly.
 * - COMPLETED/CANCELLED jobs are history and never reused.
 * - When workshop name is cleared, no-op (existing workshop jobs stay as-is).
 */
export async function syncDetailingToWorkshop(detailingId: string): Promise<
  { action: 'skip' | 'create' | 'update'; reason?: string; workshopJobId?: string }
> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.VarChar(100), detailingId)
    .query(
      `SELECT id, vehicle_number, send_to_workshop, remarks
       FROM fc_detailing_jobs
       WHERE id = @id`,
    );

  const row = result.recordset[0];
  if (!row) return { action: 'skip', reason: 'detailing row not found' };

  const vehicleNumber: string = (row.vehicle_number ?? '').trim();
  const workshopName: string = (row.send_to_workshop ?? '').trim();
  if (!vehicleNumber || !workshopName) {
    return { action: 'skip', reason: 'vehicle_number or send_to_workshop empty' };
  }

  const vehicle = await db.vehicle.findUnique({
    where: { vehicleNumber },
    select: { id: true },
  });
  if (!vehicle) {
    return { action: 'skip', reason: `vehicle ${vehicleNumber} not found in fleet` };
  }

  const existingActive = await findActiveWorkshopJob(vehicle.id);

  if (existingActive) {
    // Already tracked — update the link to point to this detailing row if needed
    if (existingActive.jobId !== detailingId) {
      await db.workshopJob.update({
        where: { id: existingActive.id },
        data: { jobId: detailingId },
      });
      return { action: 'update', workshopJobId: existingActive.id };
    }
    return { action: 'skip', reason: 'already tracked', workshopJobId: existingActive.id };
  }

  // No active job for this vehicle — create one
  const notes = row.remarks ? `From detailing ${detailingId}. Notes: ${row.remarks}` : `From detailing ${detailingId}`;
  const created = await db.workshopJob.create({
    data: {
      vehicleId: vehicle.id,
      jobId: detailingId,
      workshopName,
      repairType: 'SERVICING',
      status: 'CHECK_IN',
      notes: notes.slice(0, 1000),
    },
    select: { id: true },
  });

  return { action: 'create', workshopJobId: created.id };
}
