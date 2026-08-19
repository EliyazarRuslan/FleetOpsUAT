import { getPool, sql } from '@/lib/db';

/**
 * breakdown_cases.hold_status / hold_reason — the week-lead ("No. 1 SRT")
 * pend / pend-replacement hold. Deliberately raw-SQL only (NOT in the Prisma
 * model): the columns are created lazily here, and adding them to the model
 * would break every select-all breakdownCase query on a DB that hasn't run
 * scripts/add-breakdown-hold-columns.ts yet.
 *
 * hold_status: 'PENDED' | 'PEND_REPLACEMENT' | NULL. hold_reason doubles as
 * the cancel reason when a lead cancels a job.
 */

let columnsEnsured = false;

/** Create the hold columns when missing (idempotent, memoized per process). */
export async function ensureHoldColumns(): Promise<void> {
  if (columnsEnsured) return;
  const pool = await getPool();
  await pool.request().query(`
    IF COL_LENGTH('breakdown_cases', 'hold_status') IS NULL
      ALTER TABLE breakdown_cases ADD hold_status NVARCHAR(32) NULL;
  `);
  await pool.request().query(`
    IF COL_LENGTH('breakdown_cases', 'hold_reason') IS NULL
      ALTER TABLE breakdown_cases ADD hold_reason NVARCHAR(500) NULL;
  `);
  columnsEnsured = true;
}

/** Lift any standing hold — an accept/assign supersedes a PENDED /
 *  PEND_REPLACEMENT park. No-op when nothing is held. */
export async function clearHold(caseId: string): Promise<void> {
  await ensureHoldColumns();
  const pool = await getPool();
  await pool
    .request()
    .input('id', sql.NVarChar(100), caseId)
    .query(`
      UPDATE breakdown_cases
      SET hold_status = NULL, hold_reason = NULL, updated_at = GETDATE()
      WHERE id = @id AND hold_status IS NOT NULL
    `);
}
