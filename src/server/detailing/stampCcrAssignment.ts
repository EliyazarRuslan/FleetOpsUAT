import { getPool, sql } from '@/lib/db';
import {
  normalizeWorkshopScopes,
  withPairSeqs,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';

/**
 * Pin a CCR/SRT onto one workshop visit. The dispatched pair moves to the
 * front (same reorder the planner write-back uses). Live visit flags reset;
 * failure history and the visit number stay.
 */
export function applyCcrStamp(
  raw: string | null | undefined,
  pairSeq: number,
  runnerName: string,
  runnerEmail: string | null,
  dispatchedAt: string,
): { next: string; matched: boolean } {
  const pairs = withPairSeqs(normalizeWorkshopScopes(raw)).map((p) => ({ ...p }));
  const idx = pairs.findIndex((p) => p.seq === pairSeq);
  if (idx < 0) return { next: JSON.stringify(pairs), matched: false };
  const base = pairs[idx];
  const assigned: (typeof pairs)[number] = {
    workshop: base.workshop,
    scope: base.scope,
    seq: base.seq,
    ccr: runnerName,
    dispatchedAt,
    ...(runnerEmail ? { ccrEmail: runnerEmail } : {}),
    ...(base.failures?.length ? { failures: base.failures } : {}),
  };
  pairs.splice(idx, 1);
  pairs.unshift(assigned);
  return { next: JSON.stringify(pairs), matched: true };
}

/** Persist {@link applyCcrStamp} onto fc_detailing_jobs. Returns whether a pair matched. */
export async function stampCcrOnDetailingJob(args: {
  jobId: string;
  pairSeq: number;
  runnerName: string;
  runnerEmail: string | null;
}): Promise<boolean> {
  const pool = await getPool();
  const row = await pool
    .request()
    .input('id', sql.NVarChar(100), args.jobId)
    .query<{ workshop_scopes: string | null; status: string | null }>(
      'SELECT workshop_scopes, status FROM fc_detailing_jobs WHERE id = @id',
    );
  if (!row.recordset[0]) return false;
  const { next, matched } = applyCcrStamp(
    row.recordset[0].workshop_scopes,
    args.pairSeq,
    args.runnerName,
    args.runnerEmail,
    new Date().toISOString(),
  );
  if (!matched) return false;
  const curStatus = (row.recordset[0].status ?? '').toUpperCase();
  const advance = ['', 'PENDING', 'WORKSHOP'].includes(curStatus);
  const req = pool
    .request()
    .input('id', sql.NVarChar(100), args.jobId)
    .input('ws', sql.NVarChar(sql.MAX), next);
  if (advance) {
    await req.query(`
      UPDATE fc_detailing_jobs
      SET workshop_scopes = @ws, status = 'IN_PROGRESS', updated_at = GETDATE()
      WHERE id = @id
    `);
  } else {
    await req.query(`
      UPDATE fc_detailing_jobs
      SET workshop_scopes = @ws, updated_at = GETDATE()
      WHERE id = @id
    `);
  }
  return true;
}
