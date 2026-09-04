/** GET /api/breakdown-roster/payout?month=yyyy-mm → PayoutReport (defaults to the current SGT month). */
import { NextRequest } from 'next/server';
import { requireModuleView } from '@/server/accessControl';
import { buildPayout } from '@/server/breakdownRoster/payout';
import { monthSg } from '@/lib/sgTime';
import { MODULE, VIEW_ROLES, fail, invalid, monthKey, ok } from '../_shared';

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, MODULE, { legacyRoles: VIEW_ROLES });
    const parsed = monthKey.safeParse(new URL(request.url).searchParams.get('month') ?? monthSg());
    if (!parsed.success) return invalid(parsed.error);
    return ok(await buildPayout(parsed.data));
  } catch (err) {
    return fail('payout GET', err);
  }
}
