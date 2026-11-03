/**
 * Idempotent migration: fc_detailing_jobs.lane_rank — the CCE-set run order
 * of the Command Center's cross-day sections (Ready to return, Wait list,
 * Open / Close Rental, Safekeeping, Test drive / self drive, Breakdown jobs).
 * NULL = unranked (the section's default order). The app also adds it lazily
 * on the first write that needs it (src/server/detailing/laneRankColumn.ts);
 * run this so it exists before then.
 *
 * Breakdown jobs is a planner lane (fc_detailing_jobs.time_slot = 'BREAKDOWN'),
 * so breakdown_cases needs no column.
 *
 * Run: npx tsx scripts/add-lane-rank-columns.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';
import { LANE_RANK_DDL } from '../src/server/detailing/laneRankColumn';

async function main() {
  const pool = await getPool();
  await pool.request().query(LANE_RANK_DDL);
  console.log('[migrate] fc_detailing_jobs.lane_rank ensured');
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
