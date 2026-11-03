/**
 * PUT /api/breakdown-roster/days  { days: RosterDayInput[] }
 *
 * Upserts hand-planned roster rows (source='PLAN'). Every non-null slot must
 * name a current SRT crew member, and nobody may hold two slots on one day. Action `edit` on the breakdown-roster module.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { pushTimesheetUpdated } from '@/server/events';
import { loadCrew } from '@/server/breakdownRoster/crew';
import { upsertDays } from '@/server/breakdownRoster/days';
import type { RosterDayInput } from '@/lib/breakdownRoster/types';
import { doubleBookingMessage, doubleBookings } from '@/lib/breakdownRoster/validation';
import { MODULE, WRITE_ROLES, badRequest, crewUserId, fail, invalid, isoDate, ok } from '../_shared';

const MAX_DAYS = 62;

const dayInput = z.object({
  date: isoDate,
  main: crewUserId.nullable(),
  standby2: crewUserId.nullable(),
  standby3: crewUserId.nullable(),
  remarks: z.string().trim().max(500).nullable(),
});

const bodySchema = z.object({ days: z.array(dayInput).min(1, 'No days supplied').max(MAX_DAYS) });

/** Slot ids not present in the crew — the UI only offers crew, so this is a guard, not UX. */
function unknownUserIds(days: readonly RosterDayInput[], crewIds: ReadonlySet<string>): string[] {
  const unknown = new Set<string>();
  for (const d of days) {
    for (const id of [d.main, d.standby2, d.standby3]) if (id && !crewIds.has(id)) unknown.add(id);
  }
  return [...unknown];
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, MODULE, 'edit', { legacyRoles: WRITE_ROLES });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return invalid(parsed.error);
    const days = parsed.data.days.map((d) => ({ ...d, remarks: d.remarks || null }));

    const crew = await loadCrew();
    const crewIds = new Set(crew.map((c) => c.userId));
    const unknown = unknownUserIds(days, crewIds);
    if (unknown.length > 0) return badRequest(`Not on the SRT crew: ${unknown.join(', ')}`);

    // One person, one slot per day — the grid blocks this too; this is the guard.
    const clashes = doubleBookings(days);
    if (clashes.length > 0) {
      const names = new Map(crew.map((c) => [c.userId, c.name]));
      return badRequest(doubleBookingMessage(clashes, (id) => names.get(id) ?? id));
    }

    const { written } = await upsertDays(days, user.userId);
    const dates = days.map((d) => d.date).sort();
    await logActionAudit(user, {
      action: 'UPDATE',
      module: MODULE,
      recordTable: 'fc_breakdown_roster_days',
      recordId: dates.length === 1 ? dates[0] : `${dates[0]}..${dates[dates.length - 1]}`,
      newValue: JSON.stringify(days),
      summary: `Roster edited: ${written} day(s)`,
    });
    // A hand-planned range may straddle a month boundary — refresh each.
    for (const month of new Set(dates.map((d) => d.slice(0, 7)))) {
      pushTimesheetUpdated({ email: null, month });
    }
    return ok({ written });
  } catch (err) {
    return fail('days PUT', err);
  }
}
