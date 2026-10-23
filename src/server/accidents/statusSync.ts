// Keeps an incident case's `status` in step when a legacy path moves its
// `section` (spec 2026-10-23 §11 M3): the /accidents register PATCH, the
// Fleet Accidents tab and workshop completion. Legacy rows (status NULL) and
// a database without the accident-management schema behave exactly as
// before — every helper here no-ops / runs the old SQL in that case.
import { getPool, getReadPool, sql } from '@/lib/db';
import { statusForSection } from '@/lib/accidents/statusSync';
import { isAccidentStatus, statusStamps, transitionPath, type AccidentStatus } from '@/lib/accidents/vocabulary';
import { lockCase } from './cases';
import { recordEvent } from './events';
import { hasAccidentManagementSchema } from './schema';
import { inAccidentTransaction, type Actor, type Exec } from './txn';

const REPAIR_COMPLETED = 'Repair Completed';

const schemaReady = async (): Promise<boolean> => hasAccidentManagementSchema(await getReadPool());

/** SET list for a status move: stamps keep-first (COALESCE), clears to NULL. */
function statusSetSql(from: AccidentStatus, to: AccidentStatus, extra: string[] = []): string {
  const { set, clear } = statusStamps(from, to);
  return [
    ...extra,
    'status = @status',
    ...set.map((c) => `${c} = COALESCE(${c}, GETDATE())`),
    ...clear.map((c) => `${c} = NULL`),
    'updated_at = GETDATE()',
  ].join(', ');
}

/**
 * After a legacy path wrote `section`, move an incident case's status to
 * match (section itself is left as written). A repaired band takes it at most
 * to QC; `allowClose` (the register's CLOSE_MX by an accidents:set-status
 * holder) lets it close. Returns the case's status, or null for a legacy row /
 * missing schema. Idempotent.
 */
export async function syncIncidentStatus(
  caseId: string, actor: Actor, note: string, opts: { allowClose?: boolean } = {},
): Promise<AccidentStatus | null> {
  if (!(await schemaReady())) return null;
  return inAccidentTransaction(async (exec) => {
    const row = await lockCase(exec, caseId);
    if (!isAccidentStatus(row.status)) return null;
    const from = row.status;
    const to = statusForSection(from, row.section ?? '', opts);
    if (to === from) return from;
    await exec()
      .input('id', sql.NVarChar(100), caseId)
      .input('status', sql.NVarChar(20), to)
      .query(`UPDATE fc_accident_cases SET ${statusSetSql(from, to)} WHERE id = @id`);
    await recordEvent(exec, caseId, { kind: 'STATUS', from, to, note }, actor);
    return to;
  }, 'syncIncidentStatus');
}

/** Record the workshop job an incident case went into (first link wins; legacy rows untouched). */
export async function linkIncidentWorkshopJob(caseId: string, jobId: string): Promise<void> {
  if (!(await schemaReady())) return;
  const pool = await getPool();
  await pool.request()
    .input('id', sql.NVarChar(100), caseId)
    .input('job', sql.NVarChar(100), jobId)
    .query(`
      UPDATE fc_accident_cases SET workshop_job_id = @job, updated_at = GETDATE()
      WHERE id = @id AND incident_no IS NOT NULL AND status IS NOT NULL AND workshop_job_id IS NULL`);
}

/** The pre-M3 completion write: every case of the plate → Repair Completed. */
async function completeLegacyCases(plate: string, legacyOnly: boolean): Promise<void> {
  const pool = await getPool();
  await pool.request()
    .input('vn', sql.VarChar(50), plate)
    .query(`
      UPDATE fc_accident_cases
      SET section = 'Repair Completed', updated_at = GETDATE()
      WHERE vehicle_number = @vn${legacyOnly ? ' AND incident_no IS NULL' : ''} AND (section IS NULL OR section <> 'Repair Completed')`);
}

/**
 * Incident cases this job repaired go to QC: those linked to it (any open
 * stage), else unlinked ones of the plate that are already IN_WORKSHOP /
 * UNDER_REPAIR — a case reported after the car went in is left alone. Each
 * moves through the allowed pipeline steps (canTransition), one STATUS event
 * per step. The register section still becomes Repair Completed; the office
 * closes the case ("Repaired & cleared"), which clears the booking hold.
 */
async function moveIncidentCasesToQc(exec: Exec, jobId: string, plate: string, actor: Actor): Promise<void> {
  const picked = await exec()
    .input('job', sql.NVarChar(100), jobId)
    .input('vn', sql.VarChar(50), plate)
    .query<{ id: string; status: string }>(`
      SELECT id, status FROM fc_accident_cases WITH (UPDLOCK, HOLDLOCK)
      WHERE incident_no IS NOT NULL AND status IS NOT NULL
        AND ((workshop_job_id = @job AND status NOT IN ('QC', 'CLOSED'))
          OR (vehicle_number = @vn AND workshop_job_id IS NULL AND status IN ('IN_WORKSHOP', 'UNDER_REPAIR')))`);
  for (const row of picked.recordset) {
    if (!isAccidentStatus(row.status)) continue;
    let from: AccidentStatus = row.status;
    for (const to of transitionPath(from, 'QC') ?? []) {
      await exec()
        .input('id', sql.NVarChar(100), row.id)
        .input('section', sql.NVarChar(200), REPAIR_COMPLETED)
        .input('status', sql.NVarChar(20), to)
        .query(`UPDATE fc_accident_cases SET ${statusSetSql(from, to, ['section = @section'])} WHERE id = @id`);
      await recordEvent(exec, row.id, { kind: 'STATUS', from, to, note: `Workshop job ${jobId} completed` }, actor);
      from = to;
    }
  }
}

/**
 * An ACCIDENT_REPAIR workshop job completed. Legacy rows move by plate as
 * they always did; incident cases move to QC only when they belong to this
 * job (a case linked to a different job is left alone).
 */
export async function completeAccidentRepairForJob(jobId: string, plate: string, actor: Actor): Promise<void> {
  if (!(await schemaReady())) {
    await completeLegacyCases(plate, false);
    return;
  }
  await completeLegacyCases(plate, true);
  await inAccidentTransaction((exec) => moveIncidentCasesToQc(exec, jobId, plate, actor), 'completeAccidentRepairForJob');
}
