/** GET /api/management-dashboard/accidents?month=&from=&to= → AccidentsPayload (404 while accident management is off). */
import { NextRequest, NextResponse } from 'next/server';
import { TAB_MODULES } from '@/lib/managementDashboard/types';
import { todaySg } from '@/lib/sgTime';
import { getReadPool } from '@/lib/db';
import { accidentSasEnabled } from '@/lib/accidents/flag';
import { requireModuleView } from '@/server/accessControl';
import { ACCIDENT_ROLES } from '@/server/accidents/lifecyclePermissions';
import { hasAccidentManagementSchema } from '@/server/accidents/schema';
import { cached } from '@/server/managementDashboard/cache';
import { loadAccidents } from '@/server/managementDashboard/accidents';
import { parseWindow } from '@/server/managementDashboard/filters';
import { DASH_VIEW_ROLES, fail } from '../_shared';

const LEGACY_ROLES = [...new Set([...DASH_VIEW_ROLES, ...ACCIDENT_ROLES])];

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, TAB_MODULES.accidents, { legacyRoles: LEGACY_ROLES });
    if (!accidentSasEnabled() || !(await hasAccidentManagementSchema(await getReadPool()))) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    const window = parseWindow(request.nextUrl.searchParams, todaySg());
    const data = await cached(`accidents:${JSON.stringify(window)}`, () => loadAccidents(window));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return fail('accidents', error);
  }
}
