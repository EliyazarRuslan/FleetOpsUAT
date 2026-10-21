// "Is the calling CCR on this job?" for read-only mobile routes that expose
// job data (readings, condition prefill). Same rule as the vehicle-reading
// write path — see jobAccessRule.ts. Foreign jobs read as 404 at the route.
import { sql } from '@/lib/db';
import {
  bindJobAccessCaller,
  isCallerAssignedToJob,
  JOB_ACCESS_COLUMNS,
  type JobAccessCaller,
  type JobAccessRow,
} from './jobAccessRule';

type Pool = { request: () => sql.Request };

export type JobAccess = 'OK' | 'NOT_FOUND' | 'NOT_ASSIGNED';

/** 'NOT_FOUND' for a missing job, 'NOT_ASSIGNED' for someone else's, else 'OK'. */
export async function callerJobAccess(pool: Pool, jobId: string, who: JobAccessCaller): Promise<JobAccess> {
  const res = await bindJobAccessCaller(pool.request(), who)
    .input('id', sql.NVarChar(100), jobId)
    .query<JobAccessRow>(`SELECT TOP 1 ${JOB_ACCESS_COLUMNS} FROM fc_detailing_jobs j WHERE j.id = @id`);
  const row = res.recordset[0];
  if (!row) return 'NOT_FOUND';
  return isCallerAssignedToJob(row, who) ? 'OK' : 'NOT_ASSIGNED';
}
