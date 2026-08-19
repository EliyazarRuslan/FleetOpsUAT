/**
 * Adds breakdown_cases.hold_status / hold_reason — the week-lead ("No. 1
 * SRT") pend / pend-replacement hold and its reason (also reused to record
 * the cancel reason). Idempotent; safe to re-run.
 *
 * Run with env loaded:
 *   set -a; source .env.local; set +a; npx tsx scripts/add-breakdown-hold-columns.ts
 */
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  await pool.request().query(`
    IF COL_LENGTH('breakdown_cases', 'hold_status') IS NULL
      ALTER TABLE breakdown_cases ADD hold_status NVARCHAR(32) NULL;
  `);
  await pool.request().query(`
    IF COL_LENGTH('breakdown_cases', 'hold_reason') IS NULL
      ALTER TABLE breakdown_cases ADD hold_reason NVARCHAR(500) NULL;
  `);
  console.log('done');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
