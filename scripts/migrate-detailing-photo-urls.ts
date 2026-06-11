/**
 * One-off migration: add `photo_urls` (NVARCHAR(MAX), JSON array of URL
 * strings) to fc_detailing_jobs so mobile-saved photos surface on the
 * Command Center detailing planner. Idempotent.
 *
 * Run: npx tsx scripts/migrate-detailing-photo-urls.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  const exists = await pool
    .request()
    .query(
      `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fc_detailing_jobs' AND COLUMN_NAME = 'photo_urls'`,
    );
  if (exists.recordset.length === 0) {
    await pool
      .request()
      .query(`ALTER TABLE fc_detailing_jobs ADD photo_urls NVARCHAR(MAX) NULL`);
    console.log('✓ added fc_detailing_jobs.photo_urls NVARCHAR(MAX)');
  } else {
    console.log('• fc_detailing_jobs.photo_urls already exists — skip');
  }

  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
