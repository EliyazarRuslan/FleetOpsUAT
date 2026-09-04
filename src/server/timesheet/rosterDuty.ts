/**
 * Breakdown Roster duty per day for one employee — feeds the RECOVERY table's
 * "Breakdown incentives" row and the day receipt's ROSTER_DUTY line. Roster
 * duty is RECOVERY-only; nothing here touches Detailing.
 *
 * Reads the roster module's own helpers (days, rate card, holidays,
 * adjustments) so the figure always equals the roster payout report.
 * Tolerates a missing roster schema (pre-migration dev) by returning nothing.
 */
import type { DayType, RosterDay, RosterSlot } from '@/lib/breakdownRoster/types';
import { rateFor } from '@/lib/breakdownRoster/payout';
import { dayTypeFor } from '@/lib/breakdownRoster/rotation';
import { listDays } from '@/server/breakdownRoster/days';
import { listRates } from '@/server/breakdownRoster/rates';
import { loadHolidaySet } from '@/server/breakdownRoster/holidays';
import { listAdjustments } from '@/server/breakdownRoster/adjustments';

export interface RosterDuty {
  slot: RosterSlot;
  dayType: DayType;
  /** Duty allowance for the day at the rate in force (DECIMAL(12,2) SGD). */
  amount: number;
}

let warnedUnavailable = false;
function warnOnce(scope: string, err: unknown): void {
  if (warnedUnavailable) return;
  warnedUnavailable = true;
  console.error(`[timesheet/rosterDuty] ${scope} unavailable — roster duty treated as 0:`, err);
}

/** Which slot (if any) the user holds on a roster day. */
export function slotOf(day: RosterDay, mobileUserId: string): RosterSlot | null {
  if (day.main === mobileUserId) return 1;
  if (day.standby2 === mobileUserId) return 2;
  if (day.standby3 === mobileUserId) return 3;
  return null;
}

/**
 * Roster duty per date (inclusive yyyy-mm-dd window): the slot held, the pay
 * class of the date and the allowance at the rate in force that day.
 */
export async function loadRosterDutyByDay(
  mobileUserId: string,
  from: string,
  to: string,
): Promise<Map<string, RosterDuty>> {
  const out = new Map<string, RosterDuty>();
  let days: RosterDay[];
  let rates: Awaited<ReturnType<typeof listRates>>;
  let holidays: Set<string>;
  try {
    [days, rates, holidays] = await Promise.all([listDays(from, to), listRates(), loadHolidaySet(from, to)]);
  } catch (err) {
    warnOnce('roster tables', err);
    return out;
  }
  for (const day of days) {
    const slot = slotOf(day, mobileUserId);
    if (slot == null) continue;
    const dayType = dayTypeFor(day.date, holidays);
    out.set(day.date, { slot, dayType, amount: rateFor(rates, slot, dayType, day.date, mobileUserId) });
  }
  return out;
}

/** Signed Σ of the user's roster adjustments for a yyyy-mm month. */
export async function rosterAdjustmentsTotal(mobileUserId: string, month: string): Promise<number> {
  try {
    const rows = await listAdjustments(month);
    const total = rows.filter((a) => a.userId === mobileUserId).reduce((s, a) => s + a.amount, 0);
    return Math.round(total * 100) / 100;
  } catch (err) {
    warnOnce('roster adjustments', err);
    return 0;
  }
}
