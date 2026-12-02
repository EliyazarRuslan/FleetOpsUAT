// Where replacement A was really handed out, for a Back-To-Back B job (context
// 2026-12-02, task 4 (c)): A went out on the parent job — R's job — so the B
// job's Replacement · In compares with (and takes its plate from) the parent
// job's exchange voucher's Replacement · Out. A chain (a B job that did its own
// Back-To-Back) walks up to the job A first went out on. UNDONE rows tie
// nothing. Read pool; none until fc_back_to_back exists.
import { sql } from '@/lib/db';
import { BACK_TO_BACK_LIMITS as L } from '@/lib/backToBack/types';
import { findJobVoucher } from '@/server/jobMarking/ensureJobVoucher';
import { hasBackToBackTable } from './schema';

type Executor = { request: () => sql.Request };

/** A chain longer than this is not followed (a loop would be a data error). */
export const MAX_CHAIN_HOPS = 10;

/**
 * The source of the row whose B job is `jobId`. The first hop takes the job's
 * own row (OPEN or CLOSED — not UNDONE); every hop above it only climbs
 * through a row closed CHAINED (that B job's return became the next
 * Back-To-Back, so A never came back in between). A row closed SWAP or
 * SEPARATE ended its A: the walk stops there, so a later Back-To-Back on
 * another replacement never inherits an old A's plate or baseline.
 */
async function parentOf(exec: Executor, jobId: string, chainedOnly: boolean): Promise<string | null> {
  const status = chainedOnly ? "status = 'CLOSED' AND closed_how = 'CHAINED'" : "status <> 'UNDONE'";
  const r = await exec.request()
    .input('jobId', sql.NVarChar(L.jobId), jobId)
    .query<{ source_job_id: string | null }>(
      `SELECT TOP 1 source_job_id FROM fc_back_to_back
       WHERE b_job_id = @jobId AND ${status} ORDER BY id DESC`,
    );
  return (r.recordset[0]?.source_job_id ?? '').trim() || null;
}

/** The job A was handed out on when `jobId` is a B job; null for any other job. */
export async function backToBackHandOverJob(exec: Executor, jobId: string): Promise<string | null> {
  if (!(await hasBackToBackTable(exec))) return null;
  let current = jobId;
  const seen = new Set([jobId]);
  for (let hop = 0; hop < MAX_CHAIN_HOPS; hop += 1) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- each hop needs the previous hop's answer (a chain walk)
    const parent = await parentOf(exec, current, hop > 0);
    if (!parent || seen.has(parent)) break;
    seen.add(parent);
    current = parent;
  }
  return current === jobId ? null : current;
}

/** That job's exchange voucher id (the one its CCR marks), or null. */
export async function backToBackHandOverVoucherId(exec: Executor, jobId: string): Promise<number | null> {
  const handOverJob = await backToBackHandOverJob(exec, jobId);
  if (!handOverJob) return null;
  const voucher = await findJobVoucher(handOverJob, 'exchange');
  return voucher?.id ?? null;
}
