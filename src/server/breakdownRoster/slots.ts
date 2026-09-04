import type { RosterCrewMember, RosterSlotsToday } from '@/lib/breakdownRoster/types';
import { dutyWeekStart } from '@/lib/breakdownRoster/rotation';
import { todaySg } from '@/lib/sgTime';
import { listDays } from './days';
import { loadCrew } from './crew';

/**
 * Who is Main / Standby 2 / Standby 3 on one SGT date, resolved to crew
 * members. Used by the Command Center roster button, the mobile header and
 * the No. 1 SRT lead derivation. A slot whose user is no longer in the crew
 * (deactivated) still resolves by id so history stays readable.
 */
export async function slotsForDate(dateSg: string = todaySg()): Promise<RosterSlotsToday> {
  const [days, crew] = await Promise.all([listDays(dateSg, dateSg), loadCrew()]);
  const day = days[0];
  const byId = new Map(crew.map((c) => [c.userId, c]));
  const resolve = (id: string | null | undefined): RosterCrewMember | null =>
    id ? (byId.get(id) ?? { userId: id, name: id, email: null, active: false }) : null;
  return {
    date: dateSg,
    dutyWeekStart: dutyWeekStart(dateSg),
    main: resolve(day?.main),
    standby2: resolve(day?.standby2),
    standby3: resolve(day?.standby3),
  };
}
