// Command Center counting rules — ONE place that says what a number on the
// planner means, shared by the Board, the Table, the Calendar, the KPI tiles,
// the server board read and the SLA detector. Pure (no React, no DB) so both
// the API routes and the client import it.
//
// Rules:
//   • Booked (capacity) — every job dated that day in that lane EXCEPT
//     CANCELLED. Completed and Ready to Return jobs still used the slot, so
//     they count. This is exactly what the create-job guard counts before it
//     diverts a new job to the Wait List, and what the calendar's lane bars
//     draw, so "5/7" reads the same everywhere.
//   • Day total — the same rule across every lane (KPI "Total jobs" and the
//     calendar day number).
//   • Open breakdown cases — breakdown_cases still OPEN whose source detailing
//     job (if any) was not cancelled. Used by the Board column, the KPI tile
//     and the SLA rules that read breakdown cases.

/** SQL twin of {@link countsTowardBoard} for `fc_detailing_jobs` rows. */
export const BOOKED_STATUS_SQL = "(status IS NULL OR status <> 'CANCELLED')";

/** SQL guard for a query that LEFT JOINs the source job as `dj`: a breakdown
 *  case whose planner job was cancelled is not live work. */
export const LIVE_SOURCE_JOB_SQL = "(dj.id IS NULL OR dj.status IS NULL OR dj.status <> 'CANCELLED')";

function isCancelled(status: string | null | undefined): boolean {
  return String(status ?? '').trim().toUpperCase() === 'CANCELLED';
}

/** Does a job with this status count toward capacity and day totals? */
export function countsTowardBoard(status: string | null | undefined): boolean {
  return !isCancelled(status);
}

/** The lane a row sits in — a blank lane renders (and counts) in 0930. */
export function laneOf(timeSlot: string | null | undefined): string {
  return String(timeSlot ?? '').trim() || '0930';
}

export interface LaneStatusCount {
  timeSlot: string | null | undefined;
  status: string | null | undefined;
  count: number;
}

/** Booked jobs per lane from a `GROUP BY time_slot, status` result. */
export function bookedBySlot(rows: readonly LaneStatusCount[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    if (!countsTowardBoard(row.status)) continue;
    if (!Number.isFinite(row.count) || row.count <= 0) continue;
    const lane = laneOf(row.timeSlot);
    out[lane] = (out[lane] ?? 0) + row.count;
  }
  return out;
}

/** Booked count for one lane: the server's number when present, else the
 *  visible rows (an older cached response without `slotBooked`). */
export function slotBooked(
  booked: Record<string, number> | undefined,
  slot: string,
  visibleRows: number,
): number {
  return booked?.[slot] ?? visibleRows;
}

/** Lane metadata with the live (Traffic-set) capacities folded in. The seed
 *  numbers stand only until the capacities fetch lands. */
export function withCapacities<T extends { key: string; maxSlots?: number }>(
  meta: readonly T[],
  capacities: Record<string, number> | undefined,
): T[] {
  return meta.map((m) => ({ ...m, maxSlots: capacities?.[m.key] ?? m.maxSlots }));
}

interface BreakdownCaseLike {
  status?: string | null;
  sourceJob?: { status?: string | null } | null;
}

/** Breakdown cases that are still live work — not cancelled themselves and
 *  not replicated from a planner job that was cancelled. */
export function liveBreakdownCases<T extends BreakdownCaseLike>(cases: readonly T[]): T[] {
  return cases.filter((c) => !isCancelled(c.status) && !isCancelled(c.sourceJob?.status));
}
