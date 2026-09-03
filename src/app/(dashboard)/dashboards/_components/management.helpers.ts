import { formatCurrency } from '@/lib/utils';
import type { DashboardPeriod, ManagementPayload } from '@/server/dashboards/types';

/* ----------------------------------------------------------------------------
 * ManagementDashboard — pure helpers for derived figures and a11y summaries.
 * -------------------------------------------------------------------------- */

export const PERIOD_LABEL: Record<DashboardPeriod, string> = {
  day: 'per day',
  week: 'per week',
  month: 'per month',
};

export interface ManagementFigures {
  jobsTotal: number;
  runRatePoints: { date: string; count: number }[];
  billsOutstanding: number;
  incentivesSub: string;
  hasAnyData: boolean;
}

export function deriveFigures(data: ManagementPayload): ManagementFigures {
  const { runRate, cost, vehicleStatus, jobStatus, incentives, billsValue } = data;

  const jobsTotal = runRate.reduce((s, b) => s + b.count, 0);
  const runRatePoints = runRate.map((b) => ({ date: b.bucket, count: b.count }));
  const billsOutstanding = billsValue
    .filter((b) => b.label.toUpperCase() !== 'PAID')
    .reduce((s, b) => s + b.count, 0);

  const incentivesSub =
    incentives.pending > 0
      ? `${formatCurrency(incentives.pending)} pending`
      : `${formatCurrency(incentives.total)} earned`;

  const hasAnyData =
    jobsTotal > 0 ||
    cost.total > 0 ||
    vehicleStatus.length > 0 ||
    jobStatus.length > 0 ||
    billsValue.length > 0 ||
    incentives.total > 0;

  return { jobsTotal, runRatePoints, billsOutstanding, incentivesSub, hasAnyData };
}

/** a11y chart summary — "Vehicle status: 12 available, 3 workshop" or a no-data note. */
export function statusSummary(prefix: string, items: { label: string; count: number }[]): string {
  return items.length
    ? `${prefix}: ${items.map((v) => `${v.count} ${v.label.replace(/_/g, ' ').toLowerCase()}`).join(', ')}`
    : `${prefix}: no data`;
}
