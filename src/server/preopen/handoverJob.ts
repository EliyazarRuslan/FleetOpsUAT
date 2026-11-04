// Job-keyed handover (plan open question 12). A route may pass a Command
// Center job id with a handover; the pre-open guard honours it only after this
// server-side check: the job exists, is on the same plate (normalised on both
// sides) and is a rental job. A client-sent id is never trusted on its own.
import { getReadPool, sql } from '@/lib/db';
import { isOpenRentalDetailingJob } from '@/lib/openRental';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { normalizePlate } from '@/server/vehicleCondition/rows';

const JOB_ID_MAX = 100;

interface JobRow {
  id: string;
  vehicle_number: string | null;
  job_type: string | null;
  job_scope: string | null;
  time_slot: string | null;
}

const plateKey = (raw: string | null | undefined): string => normalizePlate(normalizeVehiclePlate(raw ?? ''));

/** The job id when it is a rental job on `plate`; otherwise null. */
export async function verifyHandoverJob(
  rawJobId: string | null | undefined, plate: string,
): Promise<string | null> {
  const jobId = (rawJobId ?? '').trim();
  const wanted = plateKey(plate);
  if (!jobId || jobId.length > JOB_ID_MAX || !wanted) return null;
  const r = await (await getReadPool()).request()
    .input('id', sql.VarChar(JOB_ID_MAX), jobId)
    .query<JobRow>(`
      SELECT id, vehicle_number, job_type, job_scope, time_slot
      FROM fc_detailing_jobs
      WHERE id = @id`);
  const job = r.recordset[0];
  if (!job || plateKey(job.vehicle_number) !== wanted) return null;
  const rental = isOpenRentalDetailingJob({
    purposeOfDetail: job.job_type,
    jobScope: job.job_scope,
    timeSlot: job.time_slot,
  });
  return rental ? jobId : null;
}
