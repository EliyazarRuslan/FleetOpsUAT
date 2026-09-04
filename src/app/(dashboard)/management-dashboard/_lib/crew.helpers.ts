/** Chart shapes for the Crew Performance band. */

import type { CompletionTrendPoint, CrewRow } from '@/lib/managementDashboard/types';

/** Stacked-bar rows: completed jobs split by category, per crew member. */
export function crewSplitRows(rows: readonly CrewRow[]): { name: string; detailing: number; recovery: number }[] {
  return rows.map((row) => ({ name: row.name, detailing: row.detailing, recovery: row.recovery }));
}

/** LineChart points for the completion trend — x is the bucket label, not a date. */
export function completionPoints(trend: readonly CompletionTrendPoint[]): { date: string; count: number }[] {
  return trend.map((point) => ({ date: point.label, count: Number(point.completionPct.toFixed(1)) }));
}
