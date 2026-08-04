import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';

type JobRow = {
  vehicle_number: string | null;
  address: string | null;
  username: string | null;
  contact_number: string | null;
  job_pic: string | null;
  job_scope: string | null;
  send_to_workshop: string | null;
};

/**
 * Replicate a BREAKDOWN-lane detailing job into an OPEN breakdown case so it
 * surfaces everywhere breakdowns live — the Recoveries page and the planner's
 * red "Breakdown Jobs" panel both read breakdown_cases, never the detailing
 * lane. Same pattern as the FAILED → Accident flow (failed-accident route);
 * the case links back via source_detailing_job_id.
 *
 * Idempotent: an OPEN case already linked to this job is reused. Throws on
 * missing job/plate/vehicle — callers treat replication as best-effort.
 */
export async function replicateBreakdownLaneJob(
  jobId: string,
): Promise<{ id: string; existed: boolean }> {
  const pool = await getReadPool();
  const jobResult = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<JobRow>(`
      SELECT TOP 1 vehicle_number, address, username, contact_number,
             job_pic, job_scope, send_to_workshop
      FROM fc_detailing_jobs WHERE id = @id
    `);
  const job = jobResult.recordset[0];
  if (!job) throw new Error(`Detailing job ${jobId} not found`);

  const plate = (job.vehicle_number ?? '').trim();
  if (!plate) throw new Error(`Detailing job ${jobId} has no vehicle number`);

  // breakdown_cases.vehicle_id is a hard FK on the Prisma vehicle master.
  const vehicle = await db.vehicle.findFirst({
    where: { vehicleNumber: plate },
    select: { id: true },
  });
  if (!vehicle) throw new Error(`Vehicle ${plate} not found in the vehicle master`);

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
      vehicleId: vehicle.id,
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
