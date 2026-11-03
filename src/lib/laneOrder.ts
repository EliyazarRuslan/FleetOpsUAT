// Manual run order of the planner's cross-day sections (Ready to return,
// Wait list, the three rental lanes, Test drive, Breakdown jobs). Persisted
// in fc_detailing_jobs.lane_rank — NOT slot_order, which is per date + slot.
// Shared by the reorder endpoint and the Command Center so the server and
// the optimistic client apply exactly the same rule.

/** Sections whose order a CCE can set. Cancelled is an archive — never. */
export const LANE_SECTIONS = [
  'READY_RETURN',
  'WAITLIST',
  'OPEN_RENTAL',
  'CLOSE_RENTAL',
  'SAFEKEEPING',
  'TEST_DRIVE',
  'BREAKDOWN',
] as const;

export type LaneSection = (typeof LANE_SECTIONS)[number];

export const LANE_SECTION_LABELS: Record<LaneSection, string> = {
  READY_RETURN: 'Ready to return',
  WAITLIST: 'Wait list',
  OPEN_RENTAL: 'Open Rental',
  CLOSE_RENTAL: 'Close Rental',
  SAFEKEEPING: 'Safekeeping',
  TEST_DRIVE: 'Test drive / self drive',
  BREAKDOWN: 'Breakdown jobs',
};

/** Upper bound on ids per section reorder — the Wait List runs past 100. */
export const MAX_LANE_REORDER_IDS = 500;

export function isLaneSection(value: unknown): value is LaneSection {
  return typeof value === 'string' && (LANE_SECTIONS as readonly string[]).includes(value);
}

export interface LaneRanked {
  id: string;
  laneRank?: number | null;
}

const isRanked = (rank: number | null | undefined): rank is number => typeof rank === 'number' && Number.isFinite(rank);

/**
 * Section run order: ranked rows first by lane_rank, then the unranked rows
 * in the order given (the section's own default order). Stable — never
 * mutates `rows`. With no ranks at all it returns the rows unchanged.
 */
export function sortByLaneRank<T extends LaneRanked>(rows: readonly T[]): T[] {
  const ranked = rows.filter((r) => isRanked(r.laneRank));
  if (ranked.length === 0) return [...rows];
  const unranked = rows.filter((r) => !isRanked(r.laneRank));
  const byRank = ranked
    .map((row, i) => ({ row, i }))
    .sort((a, b) => (a.row.laneRank as number) - (b.row.laneRank as number) || a.i - b.i)
    .map((e) => e.row);
  return [...byRank, ...unranked];
}

/** id → 1-based rank for a full section order (what a save writes). */
export function laneRanksOf(order: readonly string[]): Map<string, number> {
  return new Map(order.map((id, i) => [id, i + 1]));
}

/** New row with its rank from `ranks`; the same row when it is not listed. */
export function withLaneRank<T extends LaneRanked>(row: T, ranks: ReadonlyMap<string, number>): T {
  const rank = ranks.get(row.id);
  return rank === undefined || row.laneRank === rank ? row : { ...row, laneRank: rank };
}
