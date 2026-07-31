/**
 * One-off migration: add `veh_repl_remarks` to fc_detailing_jobs — free-text
 * notes about the REPLACEMENT vehicle, kept separate from the job's own
 * `remarks` column. Idempotent.
 *
 * Run: npx tsx scripts/add-detailing-veh-repl-remarks.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  const exists = await pool.request().query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fc_detailing_jobs' AND COLUMN_NAME = 'veh_repl_remarks'`,
  );
  if (exists.recordset.length === 0) {
    await pool.request().query(`ALTER TABLE fc_detailing_jobs ADD veh_repl_remarks NVARCHAR(500) NULL`);
    console.log('✓ added fc_detailing_jobs.veh_repl_remarks');
  } else {
    console.log('• fc_detailing_jobs.veh_repl_remarks already exists — skip');
  }
  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
