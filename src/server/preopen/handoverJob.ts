// Job-keyed handover (plan open question 12). A route may pass a Command
// Center job id with a handover; the pre-open guard honours it only after this
// server-side check. A client-sent id is never trusted on its own:
//   - the job exists, is on the same plate (normalised on both sides) and is a
//     rental job;
//   - the job is still live — not COMPLETED, READY_RETURN, CANCELLED or FAILED —
//     so a finished job id cannot be replayed for a later rental;
//   - on the phone, the caller holds a live pair on the job (the same email /
//     legacy-name rule as the Delivered route), so a field user cannot key a
//     hand-out to someone else's job.
// The web Open Rentals page lists Prisma `jobs` rows (OPEN_RENTAL_HANDOFF),
// which carry no link to the Command Center job. resolveHandoffDetailingJob
// maps one to the plate's single live rental fc_detailing_jobs row, the same
// plate-keyed link closeRental.ts uses, so a web check-out and the CCR's
// Delivered consume on the same `job:<id>`.
import { getReadPool, sql } from '@/lib/db';
import { isOpenRentalDetailingJob } from '@/lib/openRental';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import {
  normalizeWorkshopScopes, type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { normalizePlate } from '@/server/vehicleCondition/rows';

const JOB_ID_MAX = 100;

/** fc_detailing_jobs.status values that end a job: no handover can be keyed to it. */
export const CLOSED_JOB_STATUSES = ['COMPLETED', 'READY_RETURN', 'CANCELLED', 'FAILED'] as const;

/** The mobile caller a phone handover is keyed for. */
export interface HandoverAssignee {
  fullName: string;
  email: string;
}

interface JobRow {
  id: string;
  vehicle_number: string | null;
  job_type: string | null;
  job_scope: string | null;
  time_slot: string | null;
  status: string | null;
  workshop_scopes: string | null;
}

interface HandoffRow {
  vehicle_number: string | null;
}

type RentalRow = Pick<JobRow, 'id' | 'job_type' | 'job_scope' | 'time_slot'>;

/** Upper bound on live jobs read for one plate (there is normally one). */
const LIVE_JOBS_MAX = 20;

const CLOSED_SQL = CLOSED_JOB_STATUSES.map((s) => `'${s}'`).join(', ');

const plateKey = (raw: string | null | undefined): string => normalizePlate(normalizeVehiclePlate(raw ?? ''));

const isRentalJob = (job: Pick<JobRow, 'job_type' | 'job_scope' | 'time_slot'>): boolean =>
  isOpenRentalDetailingJob({ purposeOfDetail: job.job_type, jobScope: job.job_scope, timeSlot: job.time_slot });

const isLive = (status: string | null): boolean =>
  !(CLOSED_JOB_STATUSES as readonly string[]).includes((status ?? '').trim().toUpperCase());

/** Same identity rule as the Delivered route: email first, legacy name only for pairs with no email. */
function isAssignedTo(pair: WorkshopScopePair, who: HandoverAssignee): boolean {
  const meEmail = who.email.trim().toLowerCase();
  const pairEmail = (pair.ccrEmail ?? '').trim().toLowerCase();
  if (pairEmail) return meEmail !== '' && pairEmail === meEmail;
  const meName = who.fullName.trim().toLowerCase();
  return meName !== '' && (pair.ccr ?? '').trim().toLowerCase() === meName;
}

const holdsLivePair = (raw: string | null, who: HandoverAssignee): boolean =>
  normalizeWorkshopScopes(raw).some((p) => p.unsuccessful !== true && isAssignedTo(p, who));

/**
 * The job id when it is a live rental job on `plate` (and, with `assignee`,
 * one the caller holds a pair on); otherwise null.
 */
export async function verifyHandoverJob(
  rawJobId: string | null | undefined, plate: string, assignee?: HandoverAssignee | null,
): Promise<string | null> {
  const jobId = (rawJobId ?? '').trim();
  const wanted = plateKey(plate);
  if (!jobId || jobId.length > JOB_ID_MAX || !wanted) return null;
  const r = await (await getReadPool()).request()
    .input('id', sql.VarChar(JOB_ID_MAX), jobId)
    .query<JobRow>(`
      SELECT id, vehicle_number, job_type, job_scope, time_slot, status, workshop_scopes
      FROM fc_detailing_jobs
      WHERE id = @id`);
  const job = r.recordset[0];
  if (!job || plateKey(job.vehicle_number) !== wanted || !isLive(job.status)) return null;
  if (!isRentalJob(job)) return null;
  if (assignee && !holdsLivePair(job.workshop_scopes, assignee)) return null;
  return jobId;
}

/**
 * A live OPEN_RENTAL_HANDOFF `jobs.id` on `plate` → the plate's one live rental
 * fc_detailing_jobs id. null when the handoff is unknown, finished or on
 * another plate, or when the plate has no live rental job or more than one
 * (ambiguous: the route falls back to its event ref).
 */
export async function resolveHandoffDetailingJob(
  rawHandoffId: string | null | undefined, plate: string,
): Promise<string | null> {
  const handoffId = (rawHandoffId ?? '').trim();
  const wanted = plateKey(plate);
  if (!handoffId || handoffId.length > JOB_ID_MAX || !wanted) return null;
  const pool = await getReadPool();
  const h = await pool.request()
    .input('id', sql.NVarChar(JOB_ID_MAX), handoffId)
    .query<HandoffRow>(`
      SELECT v.vehicle_number
      FROM jobs j
      LEFT JOIN vehicles v ON v.id = j.source_vehicle_id
      WHERE j.id = @id AND j.job_type = 'OPEN_RENTAL_HANDOFF' AND j.status IN ('PENDING','IN_PROGRESS')`);
  const handoff = h.recordset[0];
  if (!handoff || plateKey(handoff.vehicle_number) !== wanted) return null;
  const rental = await liveRentalJobIdsOnPlate(plate);
  return rental.length === 1 ? rental[0] : null;
}

/** Ids of the live rental fc_detailing_jobs on `plate` (normalised), newest first. */
export async function liveRentalJobIdsOnPlate(plate: string): Promise<string[]> {
  const wanted = plateKey(plate);
  if (!wanted) return [];
  const d = await (await getReadPool()).request()
    .input('plate', sql.NVarChar(50), wanted)
    .query<RentalRow>(`
      SELECT TOP ${LIVE_JOBS_MAX} id, job_type, job_scope, time_slot
      FROM fc_detailing_jobs
      WHERE UPPER(REPLACE(REPLACE(vehicle_number,' ',''),'-','')) = @plate
        AND (status IS NULL OR UPPER(status) NOT IN (${CLOSED_SQL}))
      ORDER BY created_at DESC`);
  return d.recordset.filter(isRentalJob).map((job) => job.id);
}
