/** URL state for /breakdown-roster — tab + month live in the query string so links are shareable. */

export type RosterTab = 'roster' | 'rates' | 'payout';

export const ROSTER_TABS: readonly { key: RosterTab; label: string; description: string }[] = [
  { key: 'roster', label: 'Roster', description: 'Who is Main / Standby 2 / Standby 3 each day' },
  { key: 'rates', label: 'Rates', description: 'Duty-allowance rate card with effective dates' },
  { key: 'payout', label: 'Payout', description: 'Monthly duty allowance per SRT' },
];

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidMonth(value: string | null | undefined): value is string {
  return typeof value === 'string' && MONTH_RE.test(value);
}

export function resolveTab(raw: string | null): RosterTab {
  return ROSTER_TABS.some((t) => t.key === raw) ? (raw as RosterTab) : 'roster';
}

export function resolveMonth(raw: string | null, fallback: string): string {
  return isValidMonth(raw) ? raw : fallback;
}

export function buildRosterUrl({ tab, month }: { tab: RosterTab; month: string }): string {
  const params = new URLSearchParams({ tab, month });
  return `/breakdown-roster?${params.toString()}`;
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
