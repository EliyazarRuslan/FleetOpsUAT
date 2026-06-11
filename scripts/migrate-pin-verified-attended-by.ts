/**
 * One-off migration:
 *  1. mobile_users.pin_verified_at — set after first successful check-in PIN;
 *     later check-ins from that account skip the PIN prompt.
 *  2. fc_detailing_jobs.attended_by / attended_at — stamped when a CCR/SRT
 *     taps Start inside the mobile job form; shown beside the job hour in the
 *     Command Center planner.
 * Idempotent.
 *
 * Run: npx tsx scripts/migrate-pin-verified-attended-by.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function addColumn(table: string, column: string, ddl: string) {
  const pool = await getPool();
  const exists = await pool.request().query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = '${table}' AND COLUMN_NAME = '${column}'`,
  );
  if (exists.recordset.length === 0) {
    await pool.request().query(`ALTER TABLE ${table} ADD ${column} ${ddl}`);
    console.log(`✓ added ${table}.${column}`);
  } else {
    console.log(`• ${table}.${column} already exists — skip`);
  }
}

async function main() {
  await addColumn('mobile_users', 'pin_verified_at', 'DATETIME2 NULL');
  await addColumn('fc_detailing_jobs', 'attended_by', 'NVARCHAR(255) NULL');
  await addColumn('fc_detailing_jobs', 'attended_at', 'DATETIME2 NULL');
  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
