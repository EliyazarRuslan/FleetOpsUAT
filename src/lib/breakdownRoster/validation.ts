/**
 * Breakdown Roster — one person may hold only one slot (Main / Standby 2 /
 * Standby 3) on a given day. Shared by the grid's edit mode and
 * PUT /api/breakdown-roster/days so both reject the same thing.
 */

interface DaySlots {
  date: string;
  main: string | null;
  standby2: string | null;
  standby3: string | null;
}

export interface DoubleBooking {
  date: string;
  userId: string;
}

/** User ids that appear in more than one slot of this day. */
export function doubleBookedIds(day: Omit<DaySlots, 'date'> | null | undefined): string[] {
  if (!day) return [];
  const ids = [day.main, day.standby2, day.standby3].filter((id): id is string => Boolean(id));
  return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
}

/** Every same-day double booking across these days, sorted by date. */
export function doubleBookings(days: readonly DaySlots[]): DoubleBooking[] {
  return [...days]
    .sort((a, b) => a.date.localeCompare(b.date))
    .flatMap((d) => doubleBookedIds(d).map((userId) => ({ date: d.date, userId })));
}

/** "Yong is in two slots on 2026-10-03. One person can hold only one slot a day." */
export function doubleBookingMessage(clashes: readonly DoubleBooking[], nameOf: (userId: string) => string, dateLabel: (date: string) => string = (d) => d): string {
  const parts = clashes.map((c) => `${nameOf(c.userId)} is in two slots on ${dateLabel(c.date)}`);
  return `${parts.join('; ')}. One person can hold only one slot a day.`;
}
