// The Back-To-Back scope rule (src/lib/backToBack/scope.ts) for a job as the
// calling CCR's phone sees it: the same card query and mapper as the
// assignments feed, the SRT's recorded Recovery Form outcome, and whether an
// OPEN fc_back_to_back row already has this job as its source. Read pool by default; the
// confirm passes its transaction so the check runs (and locks) inside it.
import { getReadPool, sql } from '@/lib/db';
import { backToBackScope, type BackToBackScopeResult } from '@/lib/backToBack/scope';
import { BACK_TO_BACK_LIMITS as L } from '@/lib/backToBack/types';
import type { DetailingCard } from '@/lib/mobile/types';
import { OUTCOME_ACTIONS, outcomeFromAction, type VehicleOutcomeCode } from '@/lib/recoveries/vehicleOutcome';
import { CUSTODY_APPLY, DETAILING_COLUMNS, mapDetailingRow, VEHICLE_FLEET_JOIN } from '@/server/mobile/detailingCard';
import { openBackToBackByRole, type BackToBackExecutor } from './ledger';

export interface BackToBackCaller {
  email: string;
  fullName: string | null;
}

export type BackToBackJobScope =
  | { found: false }
  | { found: true; card: DetailingCard; scope: BackToBackScopeResult };

const executorOf = async (exec?: BackToBackExecutor): Promise<BackToBackExecutor> => exec ?? (await getReadPool());

/** The job as the caller's phone sees it (same query and mapper as the assignments feed). */
async function loadCard(source: BackToBackExecutor, jobId: string, caller: BackToBackCaller): Promise<DetailingCard | null> {
  const result = await source.request()
    .input('jobId', sql.NVarChar(L.jobId), jobId)
    .query<Record<string, unknown>>(
      `SELECT TOP 1 ${DETAILING_COLUMNS}
       FROM fc_detailing_jobs j
       LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = j.replacement_vehicle
         ${VEHICLE_FLEET_JOIN}
       ${CUSTODY_APPLY}
       WHERE j.id = @jobId`,
    );
  const row = result.recordset[0];
  return row ? mapDetailingRow(row, caller.fullName, caller.email) : null;
}

/** Action kinds are fixed literals from the vocabulary, never input. */
const OUTCOME_IN = OUTCOME_ACTIONS.map((a) => `'${a}'`).join(', ');

/** The SRT's latest Recovery Form outcome on the job (same source as Recovery Completed), or null. */
export async function recordedVehicleOutcome(jobId: string, exec?: BackToBackExecutor): Promise<VehicleOutcomeCode | null> {
  const source = await executorOf(exec);
  const result = await source.request()
    .input('jobId', sql.NVarChar(L.jobId), jobId)
    .query<{ action: string | null }>(
      `SELECT TOP 1 a.action FROM fc_detailing_job_actions a
       WHERE a.job_id = @jobId AND a.action IN (${OUTCOME_IN})
       ORDER BY a.created_at DESC, a.id DESC`,
    );
  return outcomeFromAction(result.recordset[0]?.action ?? null);
}

/** Whether the caller may start a Back-To-Back on this job right now. */
export async function backToBackScopeForJob(
  jobId: string,
  caller: BackToBackCaller,
  exec?: BackToBackExecutor,
): Promise<BackToBackJobScope> {
  const source = await executorOf(exec);
  const card = await loadCard(source, jobId, caller);
  if (!card) return { found: false };
  const vehicleOutcome = await recordedVehicleOutcome(jobId, source);
  // Only rows this job STARTED block it: a B job whose own row is still open
  // may start the next Back-To-Back (the chain closes that row as CHAINED).
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- runs inside the confirm transaction too, where mssql allows one request at a time on the connection; Promise.all would fail there
  const open = await openBackToBackByRole(jobId, 'source', exec);
  const scope = backToBackScope(card, { hasOpenBackToBack: open !== null, vehicleOutcome });
  return { found: true, card, scope };
}
