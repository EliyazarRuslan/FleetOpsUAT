/**
 * Date-range presets for the Management Dashboard filter bar.
 *
 * Every preset maps onto the window params the API already reads
 * (`month`, `from`, `to` — see `server/managementDashboard/filters.parseWindow`):
 * an explicit inclusive `from`/`to` pair, with `month` kept on the month the
 * page should treat as current. `today` is an SGT yyyy-mm-dd (`todaySg()`),
 * injected so the math is deterministic in tests.
 */

import { addDaysIso } from '@/lib/sgTime';

export type DatePreset = 'today' | 'week' | 'mtd' | 'full' | 'custom';

export const DATE_PRESETS: readonly { key: DatePreset; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'mtd', label: 'Month to date' },
  { key: 'full', label: 'Full month' },
  { key: 'custom', label: 'Custom' },
];

/** The slice of URL state a preset reads and writes. */
export interface RangeState {
  month: string;
  from?: string;
  to?: string;
}

/** First and last day of a yyyy-mm month. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** Monday of the ISO week containing `iso` (weeks run Monday → Sunday). */
export function weekStart(iso: string): string {
  const weekday = new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDaysIso(iso, -((weekday + 6) % 7));
}

/**
 * The window a preset selects. `full` keeps the month on screen; the others
 * anchor on today. `custom` keeps the current window — the inputs edit it.
 */
export function presetRange(preset: DatePreset, current: RangeState, today: string): RangeState {
  const thisMonth = today.slice(0, 7);
  switch (preset) {
    case 'today':
      return { month: thisMonth, from: today, to: today };
    case 'week':
      return { month: thisMonth, from: weekStart(today), to: today };
    case 'mtd':
      return { month: thisMonth, from: `${thisMonth}-01`, to: today };
    case 'full':
      return { month: current.month, ...monthRange(current.month) };
    case 'custom':
      return current;
  }
}

/** Which preset the current window reads as. A window with no from/to is the whole month. */
export function detectPreset(state: RangeState, today: string): DatePreset {
  const { from, to } = state;
  if (!from && !to) return 'full';
  if (!from || !to) return 'custom';
  if (from === today && to === today) return 'today';
  if (to === today && from === `${today.slice(0, 7)}-01`) return 'mtd';
  if (to === today && from === weekStart(today)) return 'week';
  const whole = monthRange(from.slice(0, 7));
  if (from === whole.from && to === whole.to) return 'full';
  return 'custom';
}

/** Full-month window for a newly picked month. */
export function fullMonthRange(month: string): RangeState {
  return { month, ...monthRange(month) };
}
