/* ----------------------------------------------------------------------------
 * Pure helpers for the /ai panels (anomalies, forecast, maintenance). JSX-free
 * so the panels stay small and the numbers are unit-testable.
 * -------------------------------------------------------------------------- */

import type { StatTone } from '@/components/ui/stat/statValue';

export interface Anomaly {
  type: string;
  entity: string;
  severity: string;
  description: string;
  value: number;
}

export interface MaintenanceItem {
  assetnum: string;
  gb_regno: string;
  description: string;
  status: string;
  score: number;
  factors: { daysSinceService: number; repairFrequency: number; vehicleAge: number; costRatio: number; openWOs: number };
  recommendation: string;
}

export interface ForecastSeries {
  forecast: number[];
  lower: number[];
  upper: number[];
}

export interface ForecastData {
  historical: { woMonths: string[]; woCounts: number[]; hireMonths: string[]; hireCounts: number[] };
  forecast: { months: string[]; workOrders: ForecastSeries; hires: ForecastSeries };
}

export interface ForecastPoint {
  month: string;
  actual: number | null;
  forecast: number | null;
  lower: number | null;
  upper: number | null;
}

/** Shared fetcher for the AI endpoints: throws on non-2xx so the query errors. */
export async function fetchAiJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request to ${url} failed (${res.status})`);
  return res.json() as Promise<T>;
}

/** Endpoints may return a non-array on soft failure; treat that as empty. */
export function asList<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** Counts per severity for the anomalies stat strip. */
export function severityCounts(list: Anomaly[]) {
  const count = (sev: string) => list.filter((a) => a.severity.toUpperCase() === sev).length;
  return { total: list.length, critical: count('CRITICAL'), high: count('HIGH'), medium: count('MEDIUM') };
}

/** Unique anomaly types in first-seen order (filter options). */
export function anomalyTypes(list: Anomaly[]): string[] {
  return [...new Set(list.map((a) => a.type))];
}

/** Urgency score (0–100) → tone. Numeric thresholds, not a status vocabulary. */
export function scoreTone(score: number): StatTone {
  if (score >= 70) return 'danger';
  if (score >= 30) return 'warning';
  return 'success';
}

/** Bar fill per tone, using the shared status tokens. */
export const SCORE_BAR_CLASS: Record<StatTone, string> = {
  danger: 'bg-[var(--status-danger-fg)]',
  warning: 'bg-[var(--status-warning-fg)]',
  success: 'bg-[var(--status-success-fg)]',
  info: 'bg-[var(--status-info-fg)]',
  neutral: 'bg-neutral-400',
};

/** Counts per urgency band for the maintenance stat strip. */
export function scoreBandCounts(list: MaintenanceItem[]) {
  return {
    total: list.length,
    urgent: list.filter((i) => i.score >= 70).length,
    watch: list.filter((i) => i.score >= 30 && i.score < 70).length,
  };
}

/** Actual history followed by the projected months, as one chart series. */
export function buildForecastSeries(
  months: string[],
  counts: number[],
  futureMonths: string[],
  series: ForecastSeries,
): ForecastPoint[] {
  const history = months.map((month, i) => ({ month, actual: counts[i] ?? null, forecast: null, lower: null, upper: null }));
  const future = futureMonths.map((month, i) => ({
    month,
    actual: null,
    forecast: series.forecast[i] ?? null,
    lower: series.lower[i] ?? null,
    upper: series.upper[i] ?? null,
  }));
  return [...history, ...future];
}

/** Screen-reader summary for a forecast chart. */
export function forecastSummary(subject: string, values: number[], months: string[], monthLabel: (m: string) => string): string {
  if (values.length === 0) return `${subject} forecast: no data`;
  const avg = Math.round(values.reduce((s, v) => s + v, 0) / values.length);
  const peak = Math.max(...values);
  const peakMonth = months[values.indexOf(peak)] ?? '';
  return `${subject} forecast over the next ${values.length} months: average ${avg}, peak ${peak} in ${monthLabel(peakMonth)}`;
}

/** Highest value the chart must fit: actuals, forecast and the upper band. */
export function forecastPeak(points: ForecastPoint[]): number {
  return points.reduce((peak, p) => Math.max(peak, p.actual ?? 0, p.forecast ?? 0, p.upper ?? 0), 0);
}

/**
 * Why a forecast chart has nothing to draw, or null when it does. The API
 * returns empty arrays both for "no history" and for an MX outage.
 */
export function forecastEmptyReason(points: ForecastPoint[], subject: string): string | null {
  if (points.length === 0) {
    return `No ${subject} came back from MX for the last 24 months (or MX was unreachable), so there is nothing to project from.`;
  }
  const drawable = points.some((p) => (p.actual ?? 0) > 0 || (p.forecast ?? 0) > 0);
  return drawable ? null : `MX recorded zero ${subject} in the last 24 months, so the forecast would be a flat zero.`;
}
