/**
 * Idempotent migration: mark system-generated field reports.
 *
 *   detailing_reports.auto_claimed BIT NOT NULL DEFAULT 0
 *   breakdown_reports.auto_claimed BIT NOT NULL DEFAULT 0
 *
 * 1 = the row was auto-created when a CCR/SRT completed their work on mobile
 * (scope-completed / return press, or marking a recovery RECOVERED) so the
 * incentive appears in the Incentives module without the report form. When
 * the real report is filed, the auto row is deleted and replaced by it.
 *
 * Run: npx tsx scripts/add-auto-claim-column.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  for (const table of ['detailing_reports', 'breakdown_reports'] as const) {
    await pool.request().query(`
      IF COL_LENGTH('${table}', 'auto_claimed') IS NULL
      BEGIN
        ALTER TABLE ${table}
          ADD auto_claimed BIT NOT NULL CONSTRAINT df_${table}_auto_claimed DEFAULT 0;
        PRINT '${table}.auto_claimed added';
      END
      ELSE
        PRINT '${table}.auto_claimed already exists';
    `);
    console.log(`[migrate] ${table}.auto_claimed ensured`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[migrate] failed:', err);
    process.exit(1);
  });
