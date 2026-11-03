import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';

type JobRow = {
  vehicle_number: string | null;
  vehicle_model: string | null;
  address: string | null;
  username: string | null;
  contact_number: string | null;
  job_pic: string | null;
  job_scope: string | null;
  send_to_workshop: string | null;
};

type FleetListingRow = {
  model: string | null;
  vehicle_type: string | null;
  customer_name: string | null;
  cce_customer: string | null;
  backup_cce: string | null;
};

function trimmed(value: string | null | undefined): string {
  return (value ?? '').trim();
}

function isUniqueConflict(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === 'P2002';
}

/**
 * breakdown_cases.vehicle_id is a hard FK. A plate that exists only on
 * fc_fleet_listing (or was typed on the job) never got a Prisma vehicle, so
 * replication threw and the job never reached the mobile Recoveries list.
 * Insert the master row the same way scripts/seed-vehicles-from-fleet.ts does.
 */
async function ensureVehicleId(plate: string, jobModel: string | null): Promise<string> {
  const existing = await db.vehicle.findFirst({
    where: { vehicleNumber: plate },
    select: { id: true },
  });
  if (existing) return existing.id;

  const pool = await getReadPool();
  const listing = await pool
    .request()
    .input('plate', sql.NVarChar(50), plate)
    .query<FleetListingRow>(`
      SELECT TOP 1 model, vehicle_type, customer_name, cce_customer, backup_cce
      FROM fc_fleet_listing
      WHERE LTRIM(RTRIM(vehicle_no)) = @plate
    `);
  const row = listing.recordset[0];
  const model = trimmed(row?.model) || trimmed(jobModel) || 'Unknown';

  try {
    const created = await db.vehicle.create({
      data: {
        vehicleNumber: plate,
        model: model.slice(0, 255),
        vehicleType: trimmed(row?.vehicle_type) || null,
        customerName: trimmed(row?.customer_name) || null,
        cceOwner: trimmed(row?.cce_customer) || null,
        backupOwner: trimmed(row?.backup_cce) || null,
        fleetSource: row ? 'fleet_listing' : 'breakdown_job',
      },
      select: { id: true },
    });
    return created.id;
  } catch (err) {
    if (!isUniqueConflict(err)) throw err;
    const again = await db.vehicle.findFirst({
      where: { vehicleNumber: plate },
      select: { id: true },
    });
    if (again) return again.id;
    throw err;
  }
}

/**
 * Replicate a BREAKDOWN-lane detailing job into an OPEN breakdown case so it
 * surfaces everywhere breakdowns live — the Recoveries page and the planner's
 * red "Breakdown Jobs" panel both read breakdown_cases, never the detailing
 * lane. Same pattern as the FAILED → Accident flow (failed-accident route);
 * the case links back via source_detailing_job_id.
 *
 * Idempotent: an OPEN case already linked to this job is reused. A plate
 * missing from the Prisma vehicle master is created from fc_fleet_listing
 * (or the job's model) so the case FK can be satisfied. Throws on a missing
 * job or plate — callers treat replication as best-effort.
 */
export async function replicateBreakdownLaneJob(
  jobId: string,
): Promise<{ id: string; existed: boolean }> {
  const pool = await getReadPool();
  const jobResult = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<JobRow>(`
      SELECT TOP 1 vehicle_number, vehicle_model, address, username, contact_number,
             job_pic, job_scope, send_to_workshop
      FROM fc_detailing_jobs WHERE id = @id
    `);
  const job = jobResult.recordset[0];
  if (!job) throw new Error(`Detailing job ${jobId} not found`);

  const plate = trimmed(job.vehicle_number);
  if (!plate) throw new Error(`Detailing job ${jobId} has no vehicle number`);

  const vehicleId = await ensureVehicleId(plate, job.vehicle_model);

  const existing = await db.breakdownCase.findFirst({
    where: { sourceDetailingJobId: jobId, status: 'OPEN' },
    select: { id: true },
  });
  if (existing) return { id: existing.id, existed: true };

  const scopeText = [job.send_to_workshop, job.job_scope]
    .map((s) => (s ?? '').trim())
    .filter(Boolean)
    .join(' — ');
  const created = await db.breakdownCase.create({
    data: {
      vehicleId,
      status: 'OPEN',
      severity: 'HIGH',
      incidentType: 'BREAKDOWN',
      urgency: 'URGENT',
      towRequired: false,
      summary: `Breakdown job from Command Center${scopeText ? `: ${scopeText}` : ''}`.slice(0, 500),
      location: job.address,
      customerName: job.username,
      customerPhone: job.contact_number,
      assignedCce: (job.job_pic ?? '').trim() || null,
      sourceDetailingJobId: jobId,
    },
    select: { id: true },
  });
  return { id: created.id, existed: false };
}
