import { getPool } from '@/lib/db';

/**
 * fc_detailing_jobs.lane_rank — the CCE-set run order of the cross-day
 * sections (see @/lib/laneOrder). Raw-SQL only and created lazily here, like
 * breakdown_cases.hold_status, so a deploy that lands before
 * scripts/add-lane-rank-columns.ts never breaks a write. Reads never name the
 * column (they select j.*), so they work with or without it.
 */

let ready = false;

export const LANE_RANK_DDL = `
  IF COL_LENGTH('fc_detailing_jobs', 'lane_rank') IS NULL
    ALTER TABLE fc_detailing_jobs ADD lane_rank INT NULL;
`;

/**
 * Create the column when missing (idempotent, memoized per process once it
 * exists). Resolves false — logged, never thrown — when it cannot be created,
 * so callers skip the lane_rank part of a write instead of failing it.
 */
export async function ensureLaneRankColumn(): Promise<boolean> {
  if (ready) return true;
  try {
    const pool = await getPool();
    await pool.request().query(LANE_RANK_DDL);
    ready = true;
  } catch (err) {
    console.error('[lane rank] could not ensure fc_detailing_jobs.lane_rank:', err);
  }
  return ready;
}

/** True once this process has seen the column. For callers already inside a
 *  transaction, where an ALTER from another connection could block on it. */
export function laneRankColumnKnown(): boolean {
  return ready;
}

/** Test hook — forget the memoized flag. */
export function resetLaneRankColumnCache(): void {
  ready = false;
}
