/** Chart shapes for the Incentives band. */

import type { CrewIncentive, IncentiveTrendPoint, IncentivesPayload } from '@/lib/managementDashboard/types';

export interface IncentiveBarRow {
  name: string;
  detailing: number;
  /** Recovery table net minus roster duty, so the three bars sum to the total. */
  recoveryExRoster: number;
  rosterDuty: number;
  /** Stack total — the value label rendered at the end of the bar. */
  total: number;
}

export function incentiveBarRows(crew: readonly CrewIncentive[]): IncentiveBarRow[] {
  return crew.map((row) => ({
    name: row.name,
    detailing: row.detailing,
    recoveryExRoster: Math.max(0, row.recovery - row.rosterDuty),
    rosterDuty: row.rosterDuty,
    total: row.total,
  }));
}

/**
 * Donut slices. The server fold already carves roster duty OUT of
 * `split.recovery` (see incentivesFold.ts), so the three slices are disjoint
 * and sum to the month total — no further subtraction here.
 */
export function splitSlices(split: IncentivesPayload['split']): { label: string; count: number }[] {
  return [
    { label: 'Detailing', count: Math.max(0, split.detailing) },
    { label: 'Recovery', count: Math.max(0, split.recovery) },
    { label: 'Roster duty', count: Math.max(0, split.rosterDuty) },
  ];
}

/**
 * Stacked-area series. Detailing + recovery stack to the month total, so
 * `total` is deliberately not its own band — stacking it would double the height.
 */
export function trendSeries(trend: readonly IncentiveTrendPoint[]): { date: string; values: Record<string, number> }[] {
  return trend.map((point) => ({
    date: point.month,
    values: { detailing: point.detailing, recovery: point.recovery },
  }));
}

/** Chart bar height that stays readable however many crew are on the payroll. */
export function barsHeight(count: number): number {
  return Math.max(240, count * 28);
}
