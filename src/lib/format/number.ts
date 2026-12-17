/**
 * Number display for the dashboard — one place for counts and money.
 *
 *   plural(1, 'vehicle')          vehicle
 *   fmtCount(1500, 'job')         1,500 jobs
 *   fmtInt(1234567)               1,234,567
 *   fmtMoney(1234.5)              SGD 1,234.50
 *
 * Amounts are DECIMAL(12,2) SGD (never cents), so money shows two
 * decimals by default. Times are 24h — use `fmtTime` from `./date`.
 */

const NUMBER = new Intl.NumberFormat('en-SG');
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

/** Group a reading or metric without forcing it to an integer. */
export function fmtNumber(value: number): string {
  return NUMBER.format(value);
}

/** Whole number with thousands separators: "1,234". */
export function fmtInt(value: NumberInput, fallback = '—'): string {
  const n = toNumber(value);
  return n === null ? fallback : INT.format(Math.round(n) || 0);
}

/** Count plus noun: "1 vehicle", "1,500 jobs". */
export function fmtCount(count: number, singular: string, pluralForm?: string): string {
  return `${fmtInt(count)} ${plural(count, singular, pluralForm)}`;
}

/** Legacy money outside the dashboard: "$1,234.50", "-$250.25". */
export function fmtMoneyLegacy(value: NumberInput, fallback = '—'): string {
  const n = toNumber(value);
  if (n === null) return fallback;
  return `${n < 0 ? '-' : ''}$${MONEY.format(Math.abs(n))}`;
}

const THOUSANDS = new Intl.NumberFormat('en-SG', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Exact dashboard SGD amount, including for compact values' accessible names. */
export function fmtMoney(value: NumberInput, fallback = '—'): string {
  const n = toNumber(value);
  if (n === null) return fallback;
  const amount = MONEY.format(Math.abs(n));
  return `${n < 0 && /[1-9]/.test(amount) ? '-' : ''}SGD ${amount}`;
}

export { fmtMoney as fmtMoneyExact };

/** Rate cells, approval meters and rule text omit cents on whole amounts. */
export function fmtMoneyShort(value: NumberInput): string {
  const n = toNumber(value);
  if (n === null || !Number.isInteger(n)) return fmtMoney(n);
  return `${n < 0 ? '-' : ''}SGD ${fmtInt(Math.abs(n))}`;
}

/** Chart ticks have less room than KPI tiles: whole dollars, then 1.2k or 12k. */
export function fmtMoneyAxis(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return fmtMoneyCompact(value);
  if (Math.round(abs / 1000) === 1000) return fmtMoneyCompact(Math.sign(value) * 1_000_000);
  if (abs < 1000 || !Number.isFinite(value)) return fmtMoneyShort(Math.round(value));
  return `${value < 0 ? '-' : ''}SGD ${(abs / 1000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
}

/** KPI amounts stay exact below 100,000. Billions are the largest display unit. */
export function fmtMoneyCompact(value: NumberInput, fallback = '—'): string {
  const n = toNumber(value);
  if (n === null) return fallback;
  const amount = Math.abs(n);
  if (amount < 100_000) return fmtMoney(n);
  const prefix = n < 0 ? '-SGD ' : 'SGD ';
  // Round in tenths of a thousand, then hundredths of a million, before choosing the suffix.
  const thousands = Math.round(amount / 100) / 10;
  if (thousands < 1000) return `${prefix}${THOUSANDS.format(thousands)}k`;
  const millions = Math.round(amount / 10_000) / 100;
  if (millions < 1000) return `${prefix}${MONEY.format(millions)}M`;
  return `${prefix}${MONEY.format(amount / 1e9)}B`;
}
