/**
 * Idempotent migration: category column on fc_timesheet_incentive_rows.
 *
 * The Employee Monthly Time Record's incentive table split into two
 * side-by-side tables — DETAILING (CRSVC/CRRTL jobs) and RECOVERY (CRSR /
 * breakdown jobs). Each saved row now carries which table it belongs to.
 *
 *   category NVARCHAR(20) NOT NULL DEFAULT 'DETAILING'  — 'DETAILING' | 'RECOVERY'
 *
 * Existing rows predate the split and were detailing-centric → they keep the
 * 'DETAILING' default. The old UNIQUE (email, period_month, seq) becomes
 * UNIQUE (email, period_month, category, seq) so each table numbers its own
 * rows from 1.
 *
 * Run: npx tsx scripts/add-incentive-row-category.ts
 * Safe to re-run: guarded with COL_LENGTH / index-existence checks.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF COL_LENGTH('fc_timesheet_incentive_rows', 'category') IS NULL
    BEGIN
      ALTER TABLE fc_timesheet_incentive_rows
        ADD category NVARCHAR(20) NOT NULL CONSTRAINT DF_fc_ts_inc_row_category DEFAULT 'DETAILING';
      PRINT 'category column added';
    END
    ELSE
      PRINT 'category column already exists';
  `);
  console.log('[migrate] category column ensured');

  await pool.request().query(`
    IF EXISTS (
      SELECT 1 FROM sys.key_constraints
      WHERE name = 'UQ_fc_ts_inc_row' AND parent_object_id = OBJECT_ID('fc_timesheet_incentive_rows')
    )
    BEGIN
      ALTER TABLE fc_timesheet_incentive_rows DROP CONSTRAINT UQ_fc_ts_inc_row;
      PRINT 'UQ_fc_ts_inc_row dropped';
    END
    ELSE
      PRINT 'UQ_fc_ts_inc_row already gone';
  `);

  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.key_constraints
      WHERE name = 'UQ_fc_ts_inc_row_cat' AND parent_object_id = OBJECT_ID('fc_timesheet_incentive_rows')
    )
    BEGIN
      ALTER TABLE fc_timesheet_incentive_rows
        ADD CONSTRAINT UQ_fc_ts_inc_row_cat UNIQUE (email, period_month, category, seq);
      PRINT 'UQ_fc_ts_inc_row_cat added';
    END
    ELSE
      PRINT 'UQ_fc_ts_inc_row_cat already exists';
  `);
  console.log('[migrate] per-category unique key ensured');
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('[migrate] failed:', e);
    process.exit(1);
  });
