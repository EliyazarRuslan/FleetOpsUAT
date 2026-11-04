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

const plateKey = (raw: string | null | undefined): string => normalizePlate(normalizeVehiclePlate(raw ?? ''));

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
  const rental = isOpenRentalDetailingJob({
    purposeOfDetail: job.job_type,
    jobScope: job.job_scope,
    timeSlot: job.time_slot,
  });
  if (!rental) return null;
  if (assignee && !holdsLivePair(job.workshop_scopes, assignee)) return null;
  return jobId;
}
