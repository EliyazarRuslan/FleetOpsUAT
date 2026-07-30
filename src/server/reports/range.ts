// Date-range resolution and number/date formatting for report sheets.
// Every date the reports deal in is a Singapore local calendar date — the
// planner's job_date is a DATE column with no timezone, so all "today" and
// "current month" maths is anchored to Asia/Singapore rather than the
// server's clock.
import type { ReportRange } from './types';

const SG = 'Asia/Singapore';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Today's Singapore calendar date as yyyy-mm-dd. */
export function todayIso(now: Date = new Date()): string {
  // en-CA renders as yyyy-mm-dd, which is exactly the ISO form we want.
  return now.toLocaleDateString('en-CA', { timeZone: SG });
}

/** First → last day of the Singapore month containing `now`. */
export function currentMonthRange(now: Date = new Date()): ReportRange {
  const today = todayIso(now);
  const [year, month] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${today.slice(0, 7)}-01`,
    to: `${today.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`,
  };
}

/** yyyy-mm bucket for an ISO date. */
export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

/** Every yyyy-mm month the range touches, ascending. */
export function monthsInRange(range: ReportRange): string[] {
  const out: string[] = [];
  const [fy, fm] = range.from.split('-').map(Number);
  const [ty, tm] = range.to.split('-').map(Number);
  let year = fy;
  let month = fm;
  while (year < ty || (year === ty && month <= tm)) {
    out.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return out;
}

/** en-SG display date (dd/mm/yyyy). Empty string for missing values. */
export function fmtDate(value: Date | string | null | undefined): string {
  const date = toDate(value);
  if (!date) return '';
  return date.toLocaleDateString('en-SG', { timeZone: SG, day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** en-SG display timestamp (dd/mm/yyyy, hh:mm). */
export function fmtDateTime(value: Date | string | null | undefined): string {
  const date = toDate(value);
  if (!date) return '';
  return date.toLocaleString('en-SG', {
    timeZone: SG,
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

/** Month label for trend sheets — "Jul 2026". */
export function fmtMonth(month: string): string {
  const [year, m] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1, 1)).toLocaleDateString('en-SG', {
    timeZone: 'UTC', month: 'short', year: 'numeric',
  });
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

/** One decimal place, as a number so Excel keeps it numeric. */
export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Two decimal places — money columns (DECIMAL(12,2) SGD). */
export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Percentage of `whole`, 1dp. Zero denominator → 0. */
export function pct(part: number, whole: number): number {
  return whole === 0 ? 0 : round1((part / whole) * 100);
}

/** Whole hours between two instants, 1dp. */
export function hoursBetween(start: Date, end: Date): number {
  return round1((end.getTime() - start.getTime()) / 3_600_000);
}

/** Whole days between two Singapore calendar dates. */
export function daysBetweenIso(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Median of a numeric list, 1dp. Empty list → null. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const raw = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return round1(raw);
}
