/**
 * POST /api/breakdown-roster/generate
 *   { month, startWednesday, order: [main, standby2, standby3], overwrite? }
 *
 * Fills the month with the Wednesday rotation. Existing rows are kept unless
 * `overwrite` is true. Action `generate`.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { pushTimesheetUpdated } from '@/server/events';
import { loadCrew } from '@/server/breakdownRoster/crew';
import { generateMonth } from '@/server/breakdownRoster/days';
import { dayOfWeek } from '@/lib/breakdownRoster/rotation';
import { MODULE, WRITE_ROLES, badRequest, crewUserId, fail, invalid, isoDate, monthKey, ok } from '../_shared';

const bodySchema = z.object({
  month: monthKey,
  startWednesday: isoDate.refine((d) => dayOfWeek(d) === 3, { message: 'startWednesday must be a Wednesday' }),
  order: z
    .tuple([crewUserId, crewUserId, crewUserId])
    .refine((o) => new Set(o).size === 3, { message: 'Main, Standby 2 and Standby 3 must be three different people' }),
  overwrite: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, MODULE, 'generate', { legacyRoles: WRITE_ROLES });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return invalid(parsed.error);
    const { month, startWednesday, order, overwrite } = parsed.data;

    const crewIds = new Set((await loadCrew()).map((c) => c.userId));
    const unknown = order.filter((id) => !crewIds.has(id));
    if (unknown.length > 0) return badRequest(`Not on the SRT crew: ${unknown.join(', ')}`);

    const { written } = await generateMonth({ month, startWednesday, order, overwrite, byUserId: user.userId });
    await logActionAudit(user, {
      action: 'UPDATE',
      module: MODULE,
      recordTable: 'fc_breakdown_roster_days',
      recordId: month,
      newValue: JSON.stringify({ startWednesday, order, overwrite: overwrite === true }),
      summary: `Roster generated: ${month}, ${written} day(s) written${overwrite ? ' (overwrite)' : ''}`,
    });
    pushTimesheetUpdated({ email: null, month });
    return ok({ written });
  } catch (err) {
    return fail('generate POST', err);
  }
}
