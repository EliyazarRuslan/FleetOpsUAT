/**
 * Shared yyyy-mm month helpers.
 *
 * Lifted out of `breakdown-roster/_lib/rosterUrl.ts` when the Management
 * Dashboard needed the same month arithmetic. `rosterUrl.ts` re-exports these
 * so existing roster imports keep working.
 *
 * All arithmetic is UTC on the yyyy-mm string — never local-time `new Date(iso)`.
 */

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidMonth(value: string | null | undefined): value is string {
  return typeof value === 'string' && MONTH_RE.test(value);
}

/** Shift a yyyy-mm month by whole months. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "September 2026" for a yyyy-mm month. */
export function fmtMonthLabel(month: string): string {
  if (!isValidMonth(month)) return month;
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}
