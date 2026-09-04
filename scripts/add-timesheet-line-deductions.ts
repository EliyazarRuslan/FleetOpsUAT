/**
 * Idempotent migration: fc_timesheet_deductions — CCE deductions attached to a
 * specific receipt line (a job report, the day's $10 Daily WD / $20 Saturday
 * line, or the roster duty line) instead of one blind number per day.
 *
 * The legacy fc_timesheet_adjustments.incentive_deduction stays readable as a
 * whole-day ('DAY') deduction until every row has been migrated; --migrate
 * copies non-zero legacy values here as DAY rows (once) and leaves the source
 * untouched.
 *
 * Money DECIMAL(12,2) SGD. Run: npx tsx scripts/add-timesheet-line-deductions.ts [--migrate]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  await pool.request().query(`
    IF OBJECT_ID('fc_timesheet_deductions', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_timesheet_deductions (
        id INT IDENTITY(1,1) PRIMARY KEY,
        email NVARCHAR(255) NOT NULL,
        work_date DATE NOT NULL,
        target_kind VARCHAR(16) NOT NULL,
        target_ref NVARCHAR(120) NULL,
        amount DECIMAL(12,2) NOT NULL,
        remarks NVARCHAR(500) NOT NULL,
        created_by_user_id INT NULL,
        created_by_name NVARCHAR(200) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT CK_fc_ts_ded_kind CHECK (target_kind IN ('JOB','DAILY_WD','SATURDAY','ROSTER_DUTY','DAY')),
        CONSTRAINT CK_fc_ts_ded_amount CHECK (amount > 0)
      );
      CREATE INDEX IX_fc_ts_ded_email_date ON fc_timesheet_deductions (email, work_date);
      PRINT 'fc_timesheet_deductions created';
    END
  `);
  console.log('[migrate] fc_timesheet_deductions ensured');

  if (process.argv.includes('--migrate')) {
    const r = await pool.request().query(`
      INSERT INTO fc_timesheet_deductions (email, work_date, target_kind, target_ref, amount, remarks, created_by_name)
      SELECT a.email, a.work_date, 'DAY', NULL, a.incentive_deduction,
             COALESCE(NULLIF(LTRIM(RTRIM(a.deduction_remarks)), ''), 'Migrated day-level deduction'), 'migration'
      FROM fc_timesheet_adjustments a
      WHERE a.incentive_deduction IS NOT NULL AND a.incentive_deduction > 0
        AND NOT EXISTS (
          SELECT 1 FROM fc_timesheet_deductions d
          WHERE d.email = a.email AND d.work_date = a.work_date AND d.target_kind = 'DAY'
        )`);
    console.log(`[migrate] legacy day deductions copied: ${r.rowsAffected[0]}`);
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
