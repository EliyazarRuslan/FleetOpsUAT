/**
 * Idempotent migration for Vehicle Condition (spec 2026-10-21 §5): the
 * fc_vehicle_conditions / _marks / _photos tables, their CHECKs and indexes,
 * and the voucher additions (agreement_no, customer_email, sent_*, section_locks).
 * Every statement is guarded, so re-runs are safe.
 *
 * Run:   npx tsx scripts/add-vehicle-condition.ts
 * PROD:  npx tsx scripts/add-vehicle-condition.ts --print-tsql   (prints T-SQL for SSMS; no DB connection)
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { VEHICLE_CONDITION_DDL } from '../src/server/vehicleCondition/schema';

const label = (statement: string) => statement.replace(/\s+/g, ' ').trim().slice(0, 60);

async function main() {
  if (process.argv.includes('--print-tsql')) {
    console.log(
      ['-- Run in SSMS with SQLCMD mode ON (Query > SQLCMD Mode)', ':on error exit', ...VEHICLE_CONDITION_DDL.map((s) => `${s}\nGO`)].join('\n'),
    );
    return;
  }
  const { getPool } = await import('../src/lib/db');
  const pool = await getPool();
  try {
    for (const statement of VEHICLE_CONDITION_DDL) {
      await pool.request().query(statement);
      console.log(`✓ ${label(statement)}`);
    }
  } finally {
    await pool.close();
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
