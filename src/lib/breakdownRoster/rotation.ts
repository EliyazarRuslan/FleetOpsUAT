import { addDaysIso } from '@/lib/sgTime';
import type { DayType, RosterDay, RosterDayInput } from './types';

/** 0 = Sunday … 6 = Saturday, computed in UTC on the yyyy-mm-dd string (no TZ drift). */
export function dayOfWeek(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

/** Pay class of a date: Sunday or a public holiday → SUNPH, Saturday → SAT, else WEEKDAY. */
export function dayTypeFor(iso: string, holidays: ReadonlySet<string>): DayType {
  if (holidays.has(iso)) return 'SUNPH';
  const dow = dayOfWeek(iso);
  if (dow === 0) return 'SUNPH';
  if (dow === 6) return 'SAT';
  return 'WEEKDAY';
}

/** The duty week runs Wednesday → Tuesday; returns the Wednesday that started it. */
export function dutyWeekStart(iso: string): string {
  const dow = dayOfWeek(iso); // Wed = 3
  const back = (dow - 3 + 7) % 7;
  return addDaysIso(iso, -back);
}

/** Every yyyy-mm-dd from `from` to `to` inclusive. */
export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDaysIso(d, 1)) out.push(d);
  return out;
}

/** Inclusive first/last date of a yyyy-mm month. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` };
}

export interface RotationArgs {
  from: string;
  to: string;
  /** A Wednesday on which `order` holds — [main, standby2, standby3]. */
  startWednesday: string;
  order: [string, string, string];
}

/**
 * Generate the rotation the workbook follows: each Wednesday
 * Main ← Standby 2, Standby 2 ← Standby 3, Standby 3 ← Main.
 * Standby 3 is off on Saturday and Sunday (blank). Works backwards from the
 * start Wednesday too, so a mid-month anchor still fills the whole range.
 */
export function generateRotation({ from, to, startWednesday, order }: RotationArgs): RosterDayInput[] {
  if (dayOfWeek(startWednesday) !== 3) throw new Error('startWednesday must be a Wednesday');
  const anchor = dutyWeekStart(startWednesday);
  return dateRange(from, to).map((date) => {
    const weekStart = dutyWeekStart(date);
    const weeksFromAnchor = Math.round((Date.parse(`${weekStart}T00:00:00Z`) - Date.parse(`${anchor}T00:00:00Z`)) / 604_800_000);
    const shift = ((weeksFromAnchor % 3) + 3) % 3;
    // shift 0 → [a,b,c]; shift 1 → [b,c,a]; shift 2 → [c,a,b]
    const main = order[shift % 3];
    const standby2 = order[(shift + 1) % 3];
    const standby3 = order[(shift + 2) % 3];
    const dow = dayOfWeek(date);
    return { date, main, standby2, standby3: dow === 0 || dow === 6 ? null : standby3, remarks: null };
  });
}

/** Merge generated days over existing ones: hand-edited PLAN rows win unless `overwrite`. */
export function mergeGenerated(existing: readonly RosterDay[], generated: readonly RosterDayInput[], overwrite: boolean): RosterDayInput[] {
  const byDate = new Map(existing.map((d) => [d.date, d]));
  return generated.filter((g) => overwrite || !byDate.has(g.date));
}
