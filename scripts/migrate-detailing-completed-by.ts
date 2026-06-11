/**
 * One-off migration: add `completed_by` to fc_detailing_jobs — stamped with
 * the actual completer's name (web user via planner PATCH, or mobile CCR/SRT
 * via detailing-report submit). Idempotent.
 *
 * Run: npx tsx scripts/migrate-detailing-completed-by.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  const exists = await pool.request().query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fc_detailing_jobs' AND COLUMN_NAME = 'completed_by'`,
  );
  if (exists.recordset.length === 0) {
    await pool.request().query(`ALTER TABLE fc_detailing_jobs ADD completed_by NVARCHAR(255) NULL`);
    console.log('✓ added fc_detailing_jobs.completed_by');
  } else {
    console.log('• fc_detailing_jobs.completed_by already exists — skip');
  }
  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
