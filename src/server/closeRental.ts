import { getPool, sql } from '@/lib/db';
import { laneRankMoveSet } from '@/server/detailing/laneOrder';
import { db } from '@/server/db';
import { isOpenRentalDetailingJob } from '@/lib/openRental';

/** Set fc_fleet_listing.customer_name = IDLE so the vehicle appears under Idle Vehicles. */
export async function moveFleetListingToIdle(
  vehicleNumber: string,
  actorUserId: number,
): Promise<void> {
  const pool = await getPool();
  const cur = await pool
    .request()
    .input('vn', sql.VarChar(50), vehicleNumber)
    .query<{ customer_name: string | null }>(
      'SELECT customer_name FROM fc_fleet_listing WHERE vehicle_no = @vn',
    );

  if (cur.recordset.length === 0) return;

  const priorCustomer = cur.recordset[0]?.customer_name ?? null;
  if (priorCustomer && priorCustomer.toUpperCase() === 'IDLE') return;

  const vehicle = await db.vehicle.findUnique({
    where: { vehicleNumber },
    select: { id: true },
  });

  if (vehicle) {
    await db.vehicleEvent
      .create({
        data: {
          vehicleId: vehicle.id,
          actorUserId,
          eventType: 'VEHICLE_RETURNED',
          eventSummary: `Rental closed — ${priorCustomer ?? 'customer'} → IDLE`,
          eventPayload: JSON.stringify({ movement: 'RETURNED', customer: priorCustomer }),
          occurredAt: new Date(),
        },
      })
      .catch(() => {});
  }

  await pool
    .request()
    .input('vn', sql.VarChar(50), vehicleNumber)
    .query(
      `UPDATE fc_fleet_listing SET customer_name = 'IDLE', updated_at = GETDATE() WHERE vehicle_no = @vn`,
    );
}

/** Mark an OPEN_RENTAL_HANDOFF job completed after the vehicle is returned. */
export async function completeOpenRentalHandoffJob(jobId: string): Promise<void> {
  const job = await db.job.findUnique({
    where: { id: jobId },
    select: { id: true, jobType: true, status: true },
  });
  if (!job || job.jobType !== 'OPEN_RENTAL_HANDOFF') return;
  if (job.status === 'COMPLETED' || job.status === 'CANCELLED') return;
  if (job.status !== 'IN_PROGRESS' && job.status !== 'PENDING') return;

  await db.job.update({
    where: { id: jobId },
    data: { status: 'COMPLETED' },
  });
}

async function completeOpenRentalHandoffByVehicle(vehicleNumber: string): Promise<void> {
  const vehicle = await db.vehicle.findUnique({
    where: { vehicleNumber },
    select: { id: true },
  });
  if (!vehicle) return;

  await db.job.updateMany({
    where: {
      jobType: 'OPEN_RENTAL_HANDOFF',
      sourceVehicleId: vehicle.id,
      status: { in: ['PENDING', 'IN_PROGRESS'] },
    },
    data: { status: 'COMPLETED' },
  });
}

interface DetailingRow {
  id: string;
  job_type: string | null;
  job_scope: string | null;
  time_slot: string | null;
}

async function completeOpenRentalDetailingJobById(detailingJobId: string): Promise<void> {
  const pool = await getPool();
  await pool
    .request()
    .input('id', sql.NVarChar(100), detailingJobId)
    .query(`
      UPDATE fc_detailing_jobs
      SET status = 'COMPLETED'${await laneRankMoveSet({ status: "'COMPLETED'" })}, updated_at = GETDATE()
      WHERE id = @id AND (status IS NULL OR status <> 'COMPLETED')
    `);

  await db.mobileDispatch.updateMany({
    where: {
      caseType: 'DETAILING',
      caseId: detailingJobId,
      status: { notIn: ['CANCELLED', 'COMPLETED'] },
    },
    data: { status: 'COMPLETED', completedAt: new Date() },
  });
}

async function completeOpenRentalDetailingJobsForVehicle(vehicleNumber: string): Promise<void> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('vn', sql.NVarChar(50), vehicleNumber)
    .query<DetailingRow>(`
      SELECT id, job_type, job_scope, time_slot
      FROM fc_detailing_jobs
      WHERE UPPER(LTRIM(RTRIM(vehicle_number))) = UPPER(LTRIM(RTRIM(@vn)))
        AND (status IS NULL OR status <> 'COMPLETED')
    `);

  const matchingIds = result.recordset.flatMap((row) =>
    isOpenRentalDetailingJob({
      purposeOfDetail: row.job_type,
      jobScope: row.job_scope,
      timeSlot: row.time_slot,
    })
      ? [row.id]
      : [],
  );
  await Promise.all(matchingIds.map((id) => completeOpenRentalDetailingJobById(id)));
}

/**
 * Keep web Open Rentals, mobile Jobs, and mobile Rentals in sync when a rental
 * is closed (check-in + IDLE + handoff completion).
 */
export async function finalizeOpenRentalClose(options: {
  vehicleNumber: string;
  actorUserId: number;
  moveToIdle?: boolean;
  openRentalJobId?: string | null;
  detailingJobId?: string | null;
}): Promise<void> {
  const { vehicleNumber, actorUserId, moveToIdle, openRentalJobId, detailingJobId } = options;

  if (moveToIdle) {
    await moveFleetListingToIdle(vehicleNumber, actorUserId);
  }

  if (openRentalJobId) {
    await completeOpenRentalHandoffJob(openRentalJobId);
  } else {
    await completeOpenRentalHandoffByVehicle(vehicleNumber);
  }

  if (detailingJobId) {
    await completeOpenRentalDetailingJobById(detailingJobId);
  }
  await completeOpenRentalDetailingJobsForVehicle(vehicleNumber);
}

/** True when the web handoff for this vehicle is already closed. */
export async function isOpenRentalHandoffClosed(vehicleNumber: string): Promise<boolean> {
  const closed = await getVehiclesWithClosedOpenRentalHandoff([vehicleNumber]);
  return closed.has(vehicleNumber.trim().toUpperCase());
}

/** Vehicles whose OPEN_RENTAL_HANDOFF is completed and none remain open. */
export async function getVehiclesWithClosedOpenRentalHandoff(
  vehicleNumbers: string[],
): Promise<Set<string>> {
  const normalized = [...new Set(vehicleNumbers.flatMap((v) => {
    const t = v.trim().toUpperCase();
    return t ? [t] : [];
  }))];
  if (normalized.length === 0) return new Set();

  const vehicles = await db.vehicle.findMany({
    where: { vehicleNumber: { in: normalized } },
    select: { id: true, vehicleNumber: true },
  });
  if (vehicles.length === 0) return new Set();

  const idToNumber = new Map(vehicles.map((v) => [v.id, v.vehicleNumber.toUpperCase()]));
  const ids = vehicles.map((v) => v.id);

  const [openHandoffs, closedHandoffs] = await Promise.all([
    db.job.findMany({
      where: {
        jobType: 'OPEN_RENTAL_HANDOFF',
        sourceVehicleId: { in: ids },
        status: { in: ['PENDING', 'IN_PROGRESS'] },
      },
      select: { sourceVehicleId: true },
    }),
    db.job.findMany({
      where: {
        jobType: 'OPEN_RENTAL_HANDOFF',
        sourceVehicleId: { in: ids },
        status: 'COMPLETED',
      },
      select: { sourceVehicleId: true },
    }),
  ]);

  const openVehicleIds = new Set(openHandoffs.flatMap((j) => (j.sourceVehicleId ? [j.sourceVehicleId] : [])));
  const closed = new Set<string>();
  for (const j of closedHandoffs) {
    if (!j.sourceVehicleId || openVehicleIds.has(j.sourceVehicleId)) continue;
    const vn = idToNumber.get(j.sourceVehicleId);
    if (vn) closed.add(vn);
  }
  return closed;
}

/** Backfill detailing + dispatch completion when handoff was closed on web only. */
export async function repairStaleOpenRentalClose(vehicleNumber: string): Promise<void> {
  await completeOpenRentalDetailingJobsForVehicle(vehicleNumber);
}
