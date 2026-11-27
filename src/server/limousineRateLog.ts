/** Writes Rate Log entries (fc_limousine_rate_change_log) — one row per changed
 *  rate cell, grouped by a batch id per save. Called inside the save's transaction
 *  so the log matches what was stored. Until the table exists (scripts/add-limousine-rate-change-log-table.ts)
 *  nothing is written and saves carry on. */
import { randomUUID } from 'node:crypto';
import { sql } from '@/lib/db';
import { RATE_LOG_PATH_MAX, RATE_LOG_VALUE_MAX, type RateChange, type RateLogSource } from '@/lib/limousineRateLog';

export const MISSING_RATE_LOG_TABLE = 'The Rate Log is not set up yet — run scripts/add-limousine-rate-change-log-table.ts';
const CHUNK = 150; // 7 parameters a row — well under SQL Server's 2100

/** userId null: a setup script, not a signed-in user. */
type Actor = { userId: number | null; email: string; fullName?: string };

export async function writeRateChanges(db: sql.Transaction | sql.ConnectionPool, actor: Actor, source: RateLogSource, changes: readonly RateChange[]): Promise<void> {
  if (!changes.length) return;
  const batchId = randomUUID();
  const by = (actor.fullName || actor.email || '').slice(0, 200);
  for (let offset = 0; offset < changes.length; offset += CHUNK) {
    const request = new sql.Request(db as sql.Transaction)
      .input('batch_id', sql.UniqueIdentifier, batchId)
      .input('source', sql.VarChar(20), source)
      .input('changed_by', sql.Int, actor.userId)
      .input('changed_by_name', sql.NVarChar(200), by);
    const values = changes.slice(offset, offset + CHUNK).map((c, i) => {
      request.input(`path_${i}`, sql.NVarChar(RATE_LOG_PATH_MAX), c.path.slice(0, RATE_LOG_PATH_MAX));
      request.input(`old_${i}`, sql.NVarChar(RATE_LOG_VALUE_MAX), c.oldValue ? c.oldValue.slice(0, RATE_LOG_VALUE_MAX) : null);
      request.input(`new_${i}`, sql.NVarChar(RATE_LOG_VALUE_MAX), c.newValue ? c.newValue.slice(0, RATE_LOG_VALUE_MAX) : null);
      return `(@batch_id, @source, @path_${i}, @old_${i}, @new_${i}, @changed_by, @changed_by_name)`;
    });
    await request.query(`
      IF OBJECT_ID('dbo.fc_limousine_rate_change_log', 'U') IS NOT NULL
        INSERT INTO dbo.fc_limousine_rate_change_log (batch_id, source, item_path, old_value, new_value, changed_by, changed_by_name)
        VALUES ${values.join(', ')};
    `);
  }
}
