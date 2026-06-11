/**
 * One-off migration: add reopen-request columns to fc_detailing_jobs so a
 * mobile runner can request a completed job be reopened, pending web-side
 * approval. Idempotent.
 *
 * Run: npx tsx scripts/migrate-detailing-reopen.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

const COLUMNS: Array<{ name: string; ddl: string }> = [
  { name: 'reopen_status', ddl: 'reopen_status NVARCHAR(20) NULL' },
  { name: 'reopen_requested_by', ddl: 'reopen_requested_by NVARCHAR(255) NULL' },
  { name: 'reopen_requested_at', ddl: 'reopen_requested_at DATETIME2 NULL' },
];

async function main() {
  const pool = await getPool();
  for (const col of COLUMNS) {
    const exists = await pool
      .request()
      .query(
        `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fc_detailing_jobs' AND COLUMN_NAME = '${col.name}'`,
      );
    if (exists.recordset.length === 0) {
      await pool.request().query(`ALTER TABLE fc_detailing_jobs ADD ${col.ddl}`);
      console.log(`✓ added fc_detailing_jobs.${col.name}`);
    } else {
      console.log(`• fc_detailing_jobs.${col.name} already exists — skip`);
    }
  }
  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
