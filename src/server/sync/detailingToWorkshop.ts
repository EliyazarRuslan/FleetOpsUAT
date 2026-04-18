import { db } from '@/server/db';
import { getPool, sql } from '@/lib/db';

const TERMINAL_STATUSES = ['COMPLETED', 'CANCELLED'];

/**
 * Sync a single detailing job's `send_to_workshop` value into Workshop module.
 *
 * Dedupe rule: one active Workshop job per (vehicle, workshop name).
 * - If an active (non-terminal) workshop job exists for the same vehicle+workshop,
 *   update its jobId link and notes — do NOT create a duplicate.
 * - If status is terminal (COMPLETED/CANCELLED), skip — preserves history.
 * - If vehicle changes workshop, create a new workshop job for the new workshop.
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

  // Dedupe: look for any active workshop job for this vehicle+workshop
  const existingActive = await db.workshopJob.findFirst({
    where: {
      vehicleId: vehicle.id,
      workshopName,
      status: { notIn: TERMINAL_STATUSES },
    },
    select: { id: true, jobId: true },
  });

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

  // No active job for this vehicle+workshop — create one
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
