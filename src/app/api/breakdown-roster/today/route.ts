/**
 * GET /api/breakdown-roster/today[?date=yyyy-mm-dd] → RosterSlotsToday
 *
 * Who is No. 1 / 2 / 3 today. Also readable by anyone who can view the
 * Command Center (module `detailing`) — the roster button lives on its
 * Breakdown Jobs header.
 */
import { NextRequest } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { slotsForDate } from '@/server/breakdownRoster/slots';
import { todaySg } from '@/lib/sgTime';
import { MODULE, VIEW_ROLES, fail, invalid, isoDate, ok } from '../_shared';

async function requireRosterOrCommandCenter(request: NextRequest): Promise<void> {
  try {
    await requireModuleView(request, MODULE, { legacyRoles: VIEW_ROLES });
  } catch (err) {
    if (!(err instanceof AuthError) || err.status !== 403) throw err;
    await requireModuleView(request, 'detailing');
  }
}

export async function GET(request: NextRequest) {
  try {
    await requireRosterOrCommandCenter(request);
    const parsed = isoDate.safeParse(new URL(request.url).searchParams.get('date') ?? todaySg());
    if (!parsed.success) return invalid(parsed.error);
    return ok(await slotsForDate(parsed.data));
  } catch (err) {
    return fail('today GET', err);
  }
}
