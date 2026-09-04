/** GET /api/management-dashboard/crew?month=&from=&to=&grain=&cat= → CrewPayload. */
import { NextRequest, NextResponse } from 'next/server';
import { TAB_MODULES } from '@/lib/managementDashboard/types';
import { todaySg } from '@/lib/sgTime';
import { requireModuleView } from '@/server/accessControl';
import { cached } from '@/server/managementDashboard/cache';
import { loadCrew } from '@/server/managementDashboard/crew';
import { parseWindow } from '@/server/managementDashboard/filters';
import { DASH_VIEW_ROLES, fail } from '../_shared';

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, TAB_MODULES.crew, { legacyRoles: DASH_VIEW_ROLES });
    const window = parseWindow(request.nextUrl.searchParams, todaySg());
    const data = await cached(`crew:${JSON.stringify(window)}`, () => loadCrew(window));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return fail('crew', error);
  }
}
