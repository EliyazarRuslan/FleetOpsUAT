// ── Chart theme ────────────────────────────────────────────────────────────
// One set of rules every chart follows, whether hand-rolled SVG or recharts:
//   • count axes use whole-number ticks (integerAxis / allowDecimals={false})
//   • lines are never smoothed (CHART_LINE_TYPE) and never bridge a missing day
//     (connectNulls={false} + null for no-data rows, see ratioPct/fillDailyGaps)
//   • the legend and tooltip list series in stack order (legendOrder)
//   • the tooltip shows every series plus the total (tooltipRows)
//   • margins leave room for axis and value labels (CHART_MARGIN)
//   • no data means the visible empty state (hasChartData → ChartEmpty)

import { CHART, CHART_TEXT_MIN } from './chart-tokens';

/** Lines are drawn point to point — a smoothed curve invents values between days. */
export const CHART_LINE_TYPE = 'linear' as const;

/** Recharts outer margin: headroom for top value labels, side air so end ticks never clip. */
export const CHART_MARGIN = { top: 24, right: 16, bottom: 4, left: 4 } as const;

/** Axis tick text — inherits `currentColor` so a dark (TV) theme flips it. */
export const CHART_TICK = { fill: 'currentColor', fontSize: CHART_TEXT_MIN } as const;

/** Recessive horizontal grid + axis line colour. */
export const CHART_GRID_STROKE = CHART.grid;

/** Hover band behind a bar column. */
export const CHART_CURSOR = { fill: 'var(--color-neutral-100)' } as const;

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
}

export interface IntegerAxis {
  max: number;
  ticks: number[];
}

const MAX_INTERVALS = 4;

/** Smallest 1-2-5 step that fits `max` in at most four intervals. */
function integerStep(max: number): number {
  let magnitude = 1;
  for (;;) {
    for (const base of [1, 2, 2.5, 5]) {
      const step = base * magnitude;
      if (Number.isInteger(step) && Math.ceil(max / step) <= MAX_INTERVALS) return step;
    }
    magnitude *= 10;
  }
}

/**
 * Whole-number axis for a count: ticks are integers, never repeat, start at 0
 * and end at the axis ceiling. A peak of 0 (no data) still gives a 0–1 axis.
 */
export function integerAxis(peak: number): IntegerAxis {
  const max = Number.isFinite(peak) && peak > 0 ? Math.ceil(peak) : 1;
  const step = integerStep(max);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  return { max: top, ticks };
}

/** A percentage, or null when there is nothing to divide by (draw a gap, not 0 %). */
export function ratioPct(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return null;
  return (numerator / denominator) * 100;
}

/**
 * Legend/tooltip order. A stacked chart lists the top segment first so the
 * key reads in the same order as the stack; grouped charts keep series order.
 */
export function legendOrder<T>(series: readonly T[], stacked: boolean): T[] {
  return stacked ? [...series].reverse() : [...series];
}

export interface TooltipRow extends ChartSeries {
  value: number | null;
}

type ValueBag = Readonly<Record<string, number | null | undefined>>;

function finiteOrNull(value: unknown): number | null {
  const n = typeof value === 'number' ? value : value == null ? Number.NaN : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Every series (missing ones as null) in legend order, plus the total of the known values. */
export function tooltipRows(
  series: readonly ChartSeries[],
  values: ValueBag,
  stacked: boolean,
): { rows: TooltipRow[]; total: number | null } {
  const rows = legendOrder(series, stacked).map((s) => ({ ...s, value: finiteOrNull(values[s.key]) }));
  const known = rows.filter((r) => r.value !== null);
  const total = known.length === 0 ? null : known.reduce((sum, r) => sum + (r.value ?? 0), 0);
  return { rows, total };
}

/** True when at least one row carries a non-zero value for one of the keys. */
export function hasChartData(rows: readonly object[], keys: readonly string[]): boolean {
  return rows.some((row) => keys.some((key) => {
    const value = finiteOrNull((row as Record<string, unknown>)[key]);
    return value !== null && value !== 0;
  }));
}

const DAY_MS = 86_400_000;

function dayOf(raw: string): number {
  return Date.parse(`${raw.slice(0, 10)}T00:00:00Z`);
}

/**
 * Daily series with the missing calendar days filled in as null rows, so a line
 * shows a gap where there was no snapshot instead of joining across it.
 * Inserted rows reuse the first row's date suffix (e.g. a time part).
 */
export function fillDailyGaps<T extends object>(
  rows: readonly T[],
  dateKey: keyof T & string,
  valueKeys: readonly string[],
): T[] {
  if (rows.length === 0) return [];
  const suffix = String(rows[0][dateKey]).slice(10);
  const byDay = new Map(rows.map((row) => [dayOf(String(row[dateKey])), row]));
  const days = [...byDay.keys()].filter(Number.isFinite).sort((a, b) => a - b);
  if (days.length === 0) return [...rows];
  const span = Math.round((days[days.length - 1] - days[0]) / DAY_MS);
  return Array.from({ length: span + 1 }, (_, i) => {
    const day = days[0] + i * DAY_MS;
    const existing = byDay.get(day);
    if (existing) return existing;
    const blanks = Object.fromEntries(valueKeys.map((key) => [key, null]));
    return { ...blanks, [dateKey]: `${new Date(day).toISOString().slice(0, 10)}${suffix}` } as unknown as T;
  });
}
