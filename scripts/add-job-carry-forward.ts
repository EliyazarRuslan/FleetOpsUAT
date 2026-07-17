/**
 * Idempotent migration for the Detailing Planner carry-forward system:
 *
 *   1. fc_detailing_job_moves — one row per job reschedule hop (nightly
 *      carry-forward, manual date/slot change, promote). System of record
 *      for the Job Journey timeline and past-date ghost rows.
 *   2. fc_public_holidays — dates the carry-forward sweep must skip
 *      (Sundays are always skipped). Seeded with the SG 2026 gazetted list
 *      (observed dates); maintain via SQL or a future Settings section.
 *
 * Run: npx tsx scripts/add-job-carry-forward.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';

const SG_2026_HOLIDAYS: [string, string][] = [
  ['2026-01-01', "New Year's Day"],
  ['2026-02-17', 'Chinese New Year'],
  ['2026-02-18', 'Chinese New Year (Day 2)'],
  ['2026-03-21', 'Hari Raya Puasa'],
  ['2026-04-03', 'Good Friday'],
  ['2026-05-01', 'Labour Day'],
  ['2026-05-27', 'Hari Raya Haji'],
  ['2026-06-01', 'Vesak Day (observed)'],
  ['2026-08-10', 'National Day (observed)'],
  ['2026-11-09', 'Deepavali (observed)'],
  ['2026-12-25', 'Christmas Day'],
];

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF OBJECT_ID(N'fc_detailing_job_moves', N'U') IS NULL
    BEGIN
      CREATE TABLE fc_detailing_job_moves (
        id INT IDENTITY(1,1) PRIMARY KEY,
        job_id NVARCHAR(100) NOT NULL,
        from_date DATE NOT NULL,
        from_slot NVARCHAR(20) NULL,
        to_date DATE NOT NULL,
        to_slot NVARCHAR(20) NULL,
        reason NVARCHAR(20) NOT NULL, -- CARRY_FORWARD | MANUAL | PROMOTE
        moved_by NVARCHAR(200) NULL,
        created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      );
      CREATE INDEX IX_fc_job_moves_job ON fc_detailing_job_moves (job_id);
      CREATE INDEX IX_fc_job_moves_from ON fc_detailing_job_moves (from_date);
    END
  `);

  await pool.request().query(`
    IF OBJECT_ID(N'fc_public_holidays', N'U') IS NULL
    BEGIN
      CREATE TABLE fc_public_holidays (
        id INT IDENTITY(1,1) PRIMARY KEY,
        holiday_date DATE NOT NULL UNIQUE,
        name NVARCHAR(100) NOT NULL
      );
    END
  `);

  for (const [date, name] of SG_2026_HOLIDAYS) {
    await pool.request()
      .input('d', sql.Date, date)
      .input('n', sql.NVarChar(100), name)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM fc_public_holidays WHERE holiday_date = @d)
          INSERT INTO fc_public_holidays (holiday_date, name) VALUES (@d, @n);
      `);
  }

  console.log('fc_detailing_job_moves + fc_public_holidays ready (SG 2026 seeded).');
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
