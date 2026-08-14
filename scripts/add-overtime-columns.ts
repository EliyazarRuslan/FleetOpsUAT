/**
 * Idempotent migration: add the overtime capture columns to the three tables
 * the mobile forms write.
 *
 *   detailing_reports      — the CCR's Detailing/Recoveries form report
 *   fc_runner_submissions  — the claim that report raises (Incentives → CCR Claims)
 *   breakdown_reports      — the SRT's Recovery/Breakdown report
 *
 * Columns (all nullable — an empty overtime block means none was claimed):
 *   overtime_start   VARCHAR(5)     "HH:mm"
 *   overtime_end     VARCHAR(5)     "HH:mm", may be earlier than start (past midnight)
 *   overtime_hours   DECIMAL(5,1)   derived from the pair, one decimal
 *   overtime_reason  NVARCHAR(200)  free text
 *
 * Run: npx tsx scripts/add-overtime-columns.ts
 * Safe to re-run: every ALTER is guarded with IF COL_LENGTH(...) IS NULL.
 *
 * MUST run before the overtime fields are deployed — the routes omit the
 * columns when no overtime is declared, but a declared block needs them.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

/** Fixed identifiers — nothing here comes from input. */
const TABLES = ['detailing_reports', 'fc_runner_submissions', 'breakdown_reports'] as const;

const COLUMNS = [
  { name: 'overtime_start', type: 'VARCHAR(5)' },
  { name: 'overtime_end', type: 'VARCHAR(5)' },
  { name: 'overtime_hours', type: 'DECIMAL(5,1)' },
  { name: 'overtime_reason', type: 'NVARCHAR(200)' },
] as const;

async function main() {
  const pool = await getPool();

  for (const table of TABLES) {
    for (const { name, type } of COLUMNS) {
      await pool.request().query(`
        IF COL_LENGTH('${table}', '${name}') IS NULL
        BEGIN
          ALTER TABLE ${table} ADD ${name} ${type} NULL;
          PRINT '${table}.${name} added';
        END
        ELSE
          PRINT '${table}.${name} already exists';
      `);
      console.log(`[migrate] ${table}.${name} ensured`);
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[migrate] failed:', err);
    process.exit(1);
  });
