/**
 * Idempotent migration: incentive-deduction columns on fc_timesheet_adjustments.
 *
 * The record sheet's per-day editor lets the CCE deduct from the day's
 * incentives (a spoiled job, a disputed claim) with a reason:
 *
 *   incentive_deduction DECIMAL(12,2) NULL  — $ deducted from the day's incentives
 *   deduction_remarks   NVARCHAR(500) NULL  — why it was deducted
 *
 * Money DECIMAL(12,2) SGD (house convention — never cents).
 *
 * Run: npx tsx scripts/add-timesheet-deduction-columns.ts
 * Safe to re-run: guarded with COL_LENGTH checks.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF COL_LENGTH('fc_timesheet_adjustments', 'incentive_deduction') IS NULL
    BEGIN
      ALTER TABLE fc_timesheet_adjustments ADD incentive_deduction DECIMAL(12,2) NULL;
      PRINT 'incentive_deduction added';
    END
    ELSE
      PRINT 'incentive_deduction already exists';
  `);
  console.log('[migrate] incentive_deduction ensured');

  await pool.request().query(`
    IF COL_LENGTH('fc_timesheet_adjustments', 'deduction_remarks') IS NULL
    BEGIN
      ALTER TABLE fc_timesheet_adjustments ADD deduction_remarks NVARCHAR(500) NULL;
      PRINT 'deduction_remarks added';
    END
    ELSE
      PRINT 'deduction_remarks already exists';
  `);
  console.log('[migrate] deduction_remarks ensured');
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('[migrate] failed:', e);
    process.exit(1);
  });
