import { dateRange, dayTypeFor } from './rotation';
import {
  DAY_TYPES,
  ROSTER_SLOTS,
  type DayType,
  type PayoutReport,
  type PayoutRow,
  type RosterAdjustment,
  type RosterCrewMember,
  type RosterDay,
  type RosterRate,
  type RosterSlot,
} from './types';

/** Rate in force on `date` for a slot/day type. A per-person override beats a
 *  general rate; among candidates the latest effective_from wins. */
export function rateFor(rates: readonly RosterRate[], slot: RosterSlot, dayType: DayType, date: string, userId: string): number {
  const live = rates.filter(
    (r) => r.slot === slot && r.dayType === dayType && r.effectiveFrom <= date && (r.effectiveTo == null || r.effectiveTo >= date),
  );
  const pick = (list: RosterRate[]) => list.sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0];
  const personal = pick(live.filter((r) => r.userId === userId));
  if (personal) return personal.amount;
  const general = pick(live.filter((r) => r.userId == null));
  return general ? general.amount : 0;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function emptyRow(member: RosterCrewMember): PayoutRow {
  const cell = () => ({ days: 0, amount: 0 });
  const cells = Object.fromEntries(
    ROSTER_SLOTS.map((s) => [s, Object.fromEntries(DAY_TYPES.map((d) => [d, cell()]))]),
  ) as PayoutRow['cells'];
  return {
    userId: member.userId,
    name: member.name,
    cells,
    dutyAmount: 0,
    adjustments: 0,
    total: 0,
    workingDays: { WEEKDAY: 0, SAT: 0, SUNPH: 0 },
  };
}

export interface ComputePayoutArgs {
  month: string;
  from: string;
  to: string;
  days: readonly RosterDay[];
  rates: readonly RosterRate[];
  holidays: ReadonlySet<string>;
  adjustments: readonly RosterAdjustment[];
  crew: readonly RosterCrewMember[];
}

/** Pure payout engine — every duty on the roster inside the window, priced by the rate in force that day. */
export function computePayout(args: ComputePayoutArgs): PayoutReport {
  const byDate = new Map(args.days.map((d) => [d.date, d]));
  const crewById = new Map(args.crew.map((c) => [c.userId, c]));
  const rows = new Map<string, PayoutRow>();
  const rowFor = (userId: string) => {
    let row = rows.get(userId);
    if (!row) {
      row = emptyRow(crewById.get(userId) ?? { userId, name: userId, email: null, active: false });
      rows.set(userId, row);
    }
    return row;
  };
  const missingDates: string[] = [];

  for (const date of dateRange(args.from, args.to)) {
    const day = byDate.get(date);
    if (!day) { missingDates.push(date); continue; }
    const dayType = dayTypeFor(date, args.holidays);
    const slotUsers: Array<[RosterSlot, string | null]> = [[1, day.main], [2, day.standby2], [3, day.standby3]];
    for (const [slot, userId] of slotUsers) {
      if (!userId) continue;
      const row = rowFor(userId);
      const cell = row.cells[slot][dayType];
      cell.days += 1;
      cell.amount = round2(cell.amount + rateFor(args.rates, slot, dayType, date, userId));
      row.workingDays[dayType] += 1;
    }
  }

  for (const adj of args.adjustments) {
    if (adj.periodMonth !== args.month) continue;
    rowFor(adj.userId).adjustments = round2(rowFor(adj.userId).adjustments + adj.amount);
  }

  for (const row of rows.values()) {
    row.dutyAmount = round2(ROSTER_SLOTS.reduce((s, slot) => s + DAY_TYPES.reduce((t, d) => t + row.cells[slot][d].amount, 0), 0));
    row.total = round2(row.dutyAmount + row.adjustments);
  }

  return {
    month: args.month,
    from: args.from,
    to: args.to,
    rows: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)),
    missingDates,
  };
}
