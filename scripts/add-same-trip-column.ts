/**
 * Idempotent migration for the Same Trip link: fc_detailing_jobs.same_trip_id
 * (NVARCHAR(100) NULL) and its plain index. Every statement is guarded, so
 * re-runs are safe. The column's presence switches the feature on
 * (hasSameTripColumn) — run it only on sign-off, UAT first.
 *
 * Run OFF-PEAK: the ALTER needs a schema lock on fc_detailing_jobs, a busy
 * table. Each statement sets LOCK_TIMEOUT 10000 and fails (error 1222) rather
 * than queue every other query behind a long reader — just re-run later.
 *
 * Run:   npx tsx scripts/add-same-trip-column.ts
 * PROD:  npx tsx scripts/add-same-trip-column.ts --print-tsql   (prints T-SQL for SSMS; no DB connection)
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { SAME_TRIP_DDL, sameTripPrintTsql } from '../src/server/sameTrip/schema';

const label = (statement: string) =>
  statement.replace(/^SET LOCK_TIMEOUT \d+;\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 60);

async function main() {
  if (process.argv.includes('--print-tsql')) {
    console.log(sameTripPrintTsql());
    return;
  }
  const { getPool } = await import('../src/lib/db');
  const pool = await getPool();
  try {
    for (const statement of SAME_TRIP_DDL) {
      await pool.request().query(statement);
      console.log(`✓ ${label(statement)}`);
    }
  } finally {
    await pool.close();
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
