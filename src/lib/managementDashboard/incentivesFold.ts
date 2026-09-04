/**
 * Incentives band — pure fold over one Earnings Ledger month per crew member.
 *
 * The figures are never recomputed here: `detailing` and `recovery` are the two
 * incentive tables' nets exactly as the Incentives page shows them, and
 * `monthToDate` / `projected` come from the same Earnings Pulse. The only
 * arithmetic is summation.
 *
 * Roster duty is already inside the recovery net, so `total` is
 * detailing + recovery — adding roster duty again would double-count it. The
 * donut split therefore carves roster duty back OUT of recovery so its three
 * slices add up to the total.
 *
 * All amounts are SGD, DECIMAL(12,2) semantics, rounded to 2 dp.
 */
import type { CrewIncentive, IncentiveTrendPoint, IncentivesPayload } from './types';

/** One crew member's month as the ledger loaders resolve it. */
export interface CrewIncentiveSource {
  mobileUserId: string;
  name: string;
  /** Detailing table net. */
  detailing: number;
  /** Recovery table net — includes the Breakdown Roster duty. */
  recovery: number;
  rosterDuty: number;
  deductions: number;
  /** Earnings Pulse month-to-date net (excludes roster duty planned after today). */
  monthToDate: number;
  /** Earnings Pulse month-end projection. */
  projected: number;
}

export interface IncentivesSource {
  month: string;
  crew: CrewIncentiveSource[];
  /** 6 months, oldest first, current last. */
  trend: IncentiveTrendPoint[];
  prevMonthTotal: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (rows: readonly number[]) => round2(rows.reduce((a, b) => a + b, 0));

function toRow(source: CrewIncentiveSource): CrewIncentive {
  return {
    mobileUserId: source.mobileUserId,
    name: source.name,
    detailing: round2(source.detailing),
    recovery: round2(source.recovery),
    rosterDuty: round2(source.rosterDuty),
    deductions: round2(source.deductions),
    total: round2(source.detailing + source.recovery),
  };
}

export function foldIncentives(source: IncentivesSource): IncentivesPayload {
  const crew = source.crew.map(toRow).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  const totals = sum(crew.map((c) => c.total));
  const rosterDuty = sum(crew.map((c) => c.rosterDuty));

  return {
    month: source.month,
    tiles: {
      totalMtd: sum(source.crew.map((c) => c.monthToDate)),
      projectedMonthEnd: sum(source.crew.map((c) => c.projected)),
      prevMonthTotal: round2(source.prevMonthTotal),
      rosterShare: totals > 0 ? rosterDuty / totals : 0,
      deductions: sum(crew.map((c) => c.deductions)),
    },
    crew,
    split: {
      detailing: sum(crew.map((c) => c.detailing)),
      recovery: sum(crew.map((c) => Math.max(c.recovery - c.rosterDuty, 0))),
      rosterDuty,
    },
    trend: source.trend,
  };
}
