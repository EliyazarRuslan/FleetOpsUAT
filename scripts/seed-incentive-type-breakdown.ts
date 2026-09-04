/**
 * Idempotent seed: make sure the RECOVERY incentive catalogue carries the
 * "Breakdown incentives" row that the Earnings Ledger auto-fills from the
 * Breakdown Roster duty allowance (IncentiveTable → breakdownRosterAmount).
 *
 * Dev already has it (scripts/add-incentive-types-category.ts seeded the full
 * RECOVERY list); PROD was created fresh and may carry only what the CCE team
 * has typed by hand. Missing → inserted as seq 1 with the other RECOVERY rows
 * shifted down one so it renders first, matching the record sheet. Present
 * (active or not) → left untouched, reported.
 *
 * Run:  npx tsx scripts/seed-incentive-type-breakdown.ts
 * Safe to re-run: every step is guarded; nothing is deleted or overwritten.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import sql from 'mssql';
import { getPool } from '../src/lib/db';

const TABLE = 'fc_timesheet_incentive_types';
const CATEGORY = 'RECOVERY';
const LABEL = 'Breakdown incentives';

async function main() {
  const pool = await getPool();

  const schema = await pool.request().query(`
    SELECT
      CASE WHEN OBJECT_ID('${TABLE}', 'U') IS NULL THEN 0 ELSE 1 END AS hasTable,
      CASE WHEN EXISTS (
        SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('${TABLE}') AND name = 'category'
      ) THEN 1 ELSE 0 END AS hasCategory
  `);
  const { hasTable, hasCategory } = schema.recordset[0] as { hasTable: number; hasCategory: number };
  if (!hasTable) {
    throw new Error(`${TABLE} does not exist — run scripts/add-incentive-timesheet-tables.ts first`);
  }
  if (!hasCategory) {
    throw new Error(`${TABLE}.category is missing — run scripts/add-incentive-types-category.ts first`);
  }

  const existing = await pool
    .request()
    .input('cat', sql.NVarChar(20), CATEGORY)
    .input('label', sql.NVarChar(100), LABEL)
    .query(`SELECT id, seq, active FROM ${TABLE} WHERE category = @cat AND label = @label`);

  if (existing.recordset.length > 0) {
    const row = existing.recordset[0] as { id: number; seq: number; active: boolean };
    console.log(
      `[seed] "${LABEL}" already present (id ${row.id}, seq ${row.seq}${row.active ? '' : ', INACTIVE — re-enable it in Settings → Incentive types'})`,
    );
    return;
  }

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    await new sql.Request(tx)
      .input('cat', sql.NVarChar(20), CATEGORY)
      .query(`UPDATE ${TABLE} SET seq = seq + 1, updated_at = GETDATE() WHERE category = @cat`);
    await new sql.Request(tx)
      .input('cat', sql.NVarChar(20), CATEGORY)
      .input('label', sql.NVarChar(100), LABEL)
      .query(`INSERT INTO ${TABLE} (category, label, seq, active) VALUES (@cat, @label, 1, 1)`);
    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }
  console.log(`[seed] inserted "${LABEL}" as ${CATEGORY} seq 1`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[seed] failed:', err);
    process.exit(1);
  });
