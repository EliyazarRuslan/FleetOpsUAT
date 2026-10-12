/**
 * Number display for the dashboard — one place for counts and money.
 *
 *   plural(1, 'vehicle')          vehicle
 *   fmtCount(1500, 'job')         1,500 jobs
 *   fmtInt(1234567)               1,234,567
 *   fmtMoney(1234.5)              $1,234.50   (SGD, sign before the symbol)
 *
 * Amounts are DECIMAL(12,2) SGD (never cents), so money always shows two
 * decimals. Times are 24h — use `fmtTime` from `./date`.
 */

const INT = new Intl.NumberFormat('en-SG', { maximumFractionDigits: 0 });
const MONEY = new Intl.NumberFormat('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type NumberInput = number | string | null | undefined;

function toNumber(value: NumberInput): number | null {
  if (value == null) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Singular noun for exactly 1, otherwise the plural (default: noun + "s"). */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return count === 1 ? singular : pluralForm;
}

/** Whole number with thousands separators: "1,234". */
export function fmtInt(value: NumberInput, fallback = '—'): string {
  const n = toNumber(value);
  return n === null ? fallback : INT.format(Math.round(n));
}

/** Count plus noun: "1 vehicle", "1,500 jobs". */
export function fmtCount(count: number, singular: string, pluralForm?: string): string {
  return `${fmtInt(count)} ${plural(count, singular, pluralForm)}`;
}

/** SGD money: "$1,234.50", "-$250.25". */
export function fmtMoney(value: NumberInput, fallback = '—'): string {
  const n = toNumber(value);
  if (n === null) return fallback;
  return `${n < 0 ? '-' : ''}$${MONEY.format(Math.abs(n))}`;
}
