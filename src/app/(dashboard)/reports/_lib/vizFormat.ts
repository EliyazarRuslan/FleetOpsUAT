// ── Report dashboard value formatting + series shaping ────────────────────
// Every figure on a report dashboard goes through here so the KPI band, the
// axis ticks, the tooltips and the detail table can never disagree about how a
// number reads.

import { CAT_OTHER_LABEL } from '@/components/charts/chart-tokens';
import { sgDateString } from '@/lib/sgTime';
import type { VizFormat } from './vizTypes';

const INT = new Intl.NumberFormat('en-SG', { maximumFractionDigits: 0 });
const SGD = new Intl.NumberFormat('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ONE_DP = new Intl.NumberFormat('en-SG', { maximumFractionDigits: 1 });
const CELL_NUMBER = new Intl.NumberFormat('en-SG', { maximumFractionDigits: 2 });

/**
 * Coerce a sheet cell to a number. Sheet rows arrive as `unknown` — strings from
 * DECIMAL columns, nulls from outer joins — so anything unparseable reads as 0
 * rather than poisoning a whole axis with NaN.
 */
export function toNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/,/g, '').trim());
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'boolean') return value ? 1 : 0;
  return 0;
}

/**
 * Money with the sign outside the symbol — a credit reads `-S$250.25`, never
 * `S$-250.25`.
 */
function formatSgd(value: number, digits: (abs: number) => string): string {
  return `${value < 0 ? '-' : ''}S$${digits(Math.abs(value))}`;
}

/** Hours as `12h 30m` — whole hours and minutes, never a bare decimal. */
function formatHours(value: number): string {
  const sign = value < 0 ? '-' : '';
  const total = Math.round(Math.abs(value) * 60);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return `${sign}${minutes}m`;
  if (minutes === 0) return `${sign}${hours}h`;
  return `${sign}${hours}h ${minutes}m`;
}

/**
 * The full-precision reading — KPI figures, tooltips, table cells.
 * `pct` values arrive already scaled to 0–100 (the server sends what the Excel
 * sheet shows), so 85.5 renders as "85.5%", not "8550%".
 */
export function formatValue(value: number, format: VizFormat = 'int'): string {
  switch (format) {
    case 'sgd':
      return formatSgd(value, (abs) => SGD.format(abs));
    case 'pct':
      return `${ONE_DP.format(value)}%`;
    case 'hours':
      return formatHours(value);
    case 'int':
    default:
      return INT.format(value);
  }
}

/**
 * The compact reading — axis ticks and dense bar labels, where a full figure
 * would collide with its neighbour. Money and counts get k/M suffixes; a
 * percentage is already short; hours drop to one decimal.
 */
export function formatAxisValue(value: number, format: VizFormat = 'int'): string {
  switch (format) {
    case 'sgd':
      return formatSgd(value, (abs) => compactNumber(abs));
    case 'pct':
      return `${ONE_DP.format(value)}%`;
    case 'hours':
      return `${ONE_DP.format(value)}h`;
    case 'int':
    default:
      return compactNumber(value);
  }
}

/** 1234 → "1.2k", 1_240_000 → "1.24M". Values under 1000 stay exact. */
export function compactNumber(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${ONE_DP.format(value / 1_000_000)}M`;
  if (abs >= 1_000) return `${ONE_DP.format(value / 1_000)}k`;
  return INT.format(value);
}

/** A bound formatter, for chart props that take `(n: number) => string`. */
export function valueFormatter(format: VizFormat = 'int'): (value: number) => string {
  return (value: number) => formatValue(value, format);
}

export interface CategoryDatum {
  label: string;
  count: number;
}

/**
 * Rank categories and cap them at the width of the categorical palette.
 * More than `max` categories folds the tail into one neutral "Other" bucket —
 * a seventh generated hue is never an option. Returns a new array; the input is
 * left untouched.
 */
export function foldSeries(items: readonly CategoryDatum[], max = 6): CategoryDatum[] {
  const ranked = [...items].sort((a, b) => b.count - a.count);
  if (ranked.length <= max) return ranked;

  const kept = ranked.slice(0, max);
  const folded = ranked.slice(max).reduce((sum, item) => sum + item.count, 0);
  return [...kept, { label: CAT_OTHER_LABEL, count: folded }];
}

/**
 * Collapse duplicate labels by summing them, so a sheet with one row per record
 * charts as one bar per category.
 */
export function tallyBy(
  rows: readonly Record<string, unknown>[],
  labelKey: string,
  valueKey: string | null,
): CategoryDatum[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const label = cellText(row[labelKey]) || '—';
    const value = valueKey === null ? 1 : toNumber(row[valueKey]);
    totals.set(label, (totals.get(label) ?? 0) + value);
  }
  return [...totals].map(([label, count]) => ({ label, count }));
}

/**
 * A sheet cell as display text. Numbers get thousands separators but keep their
 * decimals — a DECIMAL(12,2) money column must not be rounded away here.
 */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? CELL_NUMBER.format(value) : '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (value instanceof Date) return sgDateString(value);
  return String(value);
}
