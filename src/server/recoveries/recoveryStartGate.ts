import { sql } from '@/lib/db';
import {
  normalizeWorkshopScopes,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';

type Pool = { request: () => sql.Request };

/** Match a workshop pair to the caller — email first, name as legacy fallback. */
export function pairIsMine(p: WorkshopScopePair, name: string, email: string): boolean {
  const pe = (p.ccrEmail ?? '').trim().toLowerCase();
  return pe
    ? email !== '' && pe === email
    : name !== '' && (p.ccr ?? '').trim().toLowerCase() === name;
}

/**
 * Recovery-lane jobs (planner BREAKDOWN slot) may only be started / checked
 * in by the SRT who holds them (stamped pair, pick_up_by, or an active
 * mobile dispatch). Other SRTs may view. Detailing jobs are not gated here.
 */
export async function callerMayStartRecoveryJob(
  pool: Pool,
  jobId: string,
  caller: { id: string; email: string; fullName: string },
): Promise<{ isRecoveryLane: boolean; allowed: boolean }> {
  const job = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{
      time_slot: string | null;
      workshop_scopes: string | null;
      pick_up_by: string | null;
      case_id: string | null;
    }>(`
      SELECT TOP 1
        j.time_slot, j.workshop_scopes, j.pick_up_by,
        bc.id AS case_id
      FROM fc_detailing_jobs j
      LEFT JOIN breakdown_cases bc
        ON bc.source_detailing_job_id = j.id
        AND bc.status NOT IN ('CANCELLED')
      WHERE j.id = @id
    `);
  const row = job.recordset[0];
  if (!row) return { isRecoveryLane: false, allowed: true };

  const isRecoveryLane = (row.time_slot ?? '').trim() === 'BREAKDOWN';
  if (!isRecoveryLane) return { isRecoveryLane: false, allowed: true };

  const name = (caller.fullName ?? '').trim().toLowerCase();
  const email = (caller.email ?? '').trim().toLowerCase();
  const pairs = normalizeWorkshopScopes(row.workshop_scopes);
  if (pairs.some((p) => pairIsMine(p, name, email))) {
    return { isRecoveryLane: true, allowed: true };
  }

  const pickup = (row.pick_up_by ?? '').trim().toLowerCase();
  if (pickup && name && pickup === name) {
    return { isRecoveryLane: true, allowed: true };
  }

  if (row.case_id) {
    const dispatch = await pool
      .request()
      .input('caseId', sql.NVarChar(100), row.case_id)
      .input('me', sql.NVarChar(100), caller.id)
      .query<{ id: string }>(`
        SELECT TOP 1 id FROM fc_mobile_dispatches
        WHERE case_type = 'BREAKDOWN' AND case_id = @caseId
          AND mobile_user_id = @me
          AND status NOT IN ('CANCELLED', 'COMPLETED')
      `);
    if (dispatch.recordset[0]) return { isRecoveryLane: true, allowed: true };
  }

  return { isRecoveryLane: true, allowed: false };
}
