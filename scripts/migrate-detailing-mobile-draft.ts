/**
 * One-off migration: add `mobile_draft` (JSON) to fc_detailing_jobs so the
 * mobile-web Save button can persist the FULL form state mid-job and restore
 * it when the CCR/SRT reopens the assignment. Idempotent.
 *
 * Run: npx tsx scripts/migrate-detailing-mobile-draft.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  const exists = await pool.request().query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fc_detailing_jobs' AND COLUMN_NAME = 'mobile_draft'`,
  );
  if (exists.recordset.length === 0) {
    await pool.request().query(`ALTER TABLE fc_detailing_jobs ADD mobile_draft NVARCHAR(MAX) NULL`);
    console.log('✓ added fc_detailing_jobs.mobile_draft NVARCHAR(MAX)');
  } else {
    console.log('• fc_detailing_jobs.mobile_draft already exists — skip');
  }
  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
