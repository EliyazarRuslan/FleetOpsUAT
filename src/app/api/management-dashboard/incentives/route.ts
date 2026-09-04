/** GET /api/management-dashboard/incentives?month= → IncentivesPayload (always both categories). */
import { NextRequest, NextResponse } from 'next/server';
import { TAB_MODULES } from '@/lib/managementDashboard/types';
import { todaySg } from '@/lib/sgTime';
import { requireModuleView } from '@/server/accessControl';
import { cached } from '@/server/managementDashboard/cache';
import { parseWindow } from '@/server/managementDashboard/filters';
import { loadIncentives } from '@/server/managementDashboard/incentives';
import { DASH_VIEW_ROLES, fail } from '../_shared';

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, TAB_MODULES.incentives, { legacyRoles: DASH_VIEW_ROLES });
    const window = parseWindow(request.nextUrl.searchParams, todaySg());
    const data = await cached(`incentives:${window.month}`, () => loadIncentives(window));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return fail('incentives', error);
  }
}
