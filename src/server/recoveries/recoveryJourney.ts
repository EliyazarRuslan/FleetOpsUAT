import { db } from '@/server/db';
import { getPool, sql } from '@/lib/db';
import { pushJobUpdated } from '@/server/events';
import { recordJobAction, type JobActionKind } from '@/server/detailing/jobActions';
import {
  normalizeWorkshopScopes,
  withPairSeqs,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';

/**
 * Mirror mobile recovery actions onto the SOURCE planner job so the web
 * Command Center reflects field activity:
 *
 *   - Job Journey timeline: one fc_detailing_job_actions row per action
 *     (accept / assign / pend / cancel / on-site / recovered), reason kept.
 *   - CCR/SRT Progress: the accept/assign stamps the SRT onto the job's
 *     workshop pair (ccr + dispatchedAt), flipping "Not dispatched yet".
 *
 * Cases raised outside the Command Center lane have no source job — every
 * helper here silently no-ops for them. All callers treat this as
 * best-effort: never let a journey write fail the field action.
 */

export type RecoveryActionKind = Extract<
  JobActionKind,
  | 'RECOVERY_ACCEPTED'
  | 'RECOVERY_ASSIGNED'
  | 'RECOVERY_RETURNED'
  | 'RECOVERY_PENDED'
  | 'RECOVERY_PEND_REPLACEMENT'
  | 'RECOVERY_CANCELLED'
  | 'RECOVERY_STATUS'
>;

/** breakdown case id → source fc_detailing_jobs.id (null when caseless). */
async function sourceJobIdOf(caseId: string): Promise<string | null> {
  const row = await db.breakdownCase.findUnique({
    where: { id: caseId },
    select: { sourceDetailingJobId: true },
  });
  return row?.sourceDetailingJobId ?? null;
}

/** One Job Journey line on the case's source job. No-op for caseless jobs. */
export async function recordRecoveryAction(
  caseId: string,
  entry: {
    action: RecoveryActionKind;
    reason: string;
    detail?: string | null;
    actorName?: string | null;
    actorEmail?: string | null;
  },
): Promise<void> {
  const jobId = await sourceJobIdOf(caseId);
  if (!jobId) return;
  await recordJobAction({
    jobId,
    action: entry.action,
    reason: entry.reason,
    detail: entry.detail ?? null,
    actorName: entry.actorName ?? null,
    actorEmail: entry.actorEmail ?? null,
  });

  // Live-refresh the Command Center's job card + Journey timeline.
  pushJobUpdated({ id: jobId });
}

/**
 * Stamp the accepting/assigned SRT onto the source job's ORIGINAL workshop
 * pair (lowest visit seq — the recovery scope the SRT starts) so the
 * planner's CCR/SRT Progress panel shows who has it. Later-added pairs are
 * detailing work owned by their own CCRs and a completed visit's attribution
 * must not change — neither is touched.
 */
export async function stampRecoveryPair(
  caseId: string,
  srt: { name: string; email?: string | null },
): Promise<void> {
  const jobId = await sourceJobIdOf(caseId);
  if (!jobId) return;

  const pool = await getPool();
  const jobRow = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ workshop_scopes: string | null }>(
      'SELECT workshop_scopes FROM fc_detailing_jobs WHERE id = @id',
    );
  if (jobRow.recordset.length === 0) return;

  const pairs: WorkshopScopePair[] = withPairSeqs(
    normalizeWorkshopScopes(jobRow.recordset[0].workshop_scopes),
  );
  if (pairs.length === 0) return;

  const originalSeq = Math.min(...pairs.map((p) => p.seq ?? Infinity));
  const now = new Date().toISOString();
  let changed = false;
  const next = pairs.map((p) => {
    if (p.completed || (p.seq ?? Infinity) !== originalSeq) return p;
    changed = true;
    return {
      ...p,
      ccr: srt.name,
      ...(srt.email ? { ccrEmail: srt.email } : {}),
      dispatchedAt: p.dispatchedAt ?? now,
    };
  });
  if (!changed) return;

  await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .input('ws', sql.NVarChar(sql.MAX), JSON.stringify(next))
    .query(
      'UPDATE fc_detailing_jobs SET workshop_scopes = @ws, updated_at = GETDATE() WHERE id = @id',
    );

  // Live-refresh the Command Center — the SRT pill on the Workshop & Job
  // Scope row just changed hands.
  pushJobUpdated({ id: jobId });
}

/**
 * Clear the SRT stamp on the original recovery pair so a job returned to
 * the open pool no longer shows the previous holder on the board.
 */
export async function clearRecoveryPair(caseId: string): Promise<void> {
  const jobId = await sourceJobIdOf(caseId);
  if (!jobId) return;

  const pool = await getPool();
  const jobRow = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ workshop_scopes: string | null }>(
      'SELECT workshop_scopes FROM fc_detailing_jobs WHERE id = @id',
    );
  if (jobRow.recordset.length === 0) return;

  const pairs: WorkshopScopePair[] = withPairSeqs(
    normalizeWorkshopScopes(jobRow.recordset[0].workshop_scopes),
  );
  if (pairs.length === 0) return;

  const originalSeq = Math.min(...pairs.map((p) => p.seq ?? Infinity));
  let changed = false;
  const next = pairs.map((p) => {
    if (p.completed || (p.seq ?? Infinity) !== originalSeq) return p;
    if (!p.ccr && !p.ccrEmail && !p.dispatchedAt) return p;
    changed = true;
    const rest = { ...p };
    delete rest.ccr;
    delete rest.ccrEmail;
    delete rest.dispatchedAt;
    return rest;
  });
  if (!changed) return;

  await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .input('ws', sql.NVarChar(sql.MAX), JSON.stringify(next))
    .query(
      'UPDATE fc_detailing_jobs SET workshop_scopes = @ws, updated_at = GETDATE() WHERE id = @id',
    );
  pushJobUpdated({ id: jobId });
}
