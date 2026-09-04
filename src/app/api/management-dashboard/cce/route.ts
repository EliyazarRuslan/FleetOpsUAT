/** GET /api/management-dashboard/cce?month=&from=&to=&grain=&cat= → CcePayload. */
import { NextRequest, NextResponse } from 'next/server';
import { TAB_MODULES } from '@/lib/managementDashboard/types';
import { todaySg } from '@/lib/sgTime';
import { requireModuleView } from '@/server/accessControl';
import { cached } from '@/server/managementDashboard/cache';
import { loadCce } from '@/server/managementDashboard/cce';
import { parseWindow } from '@/server/managementDashboard/filters';
import { DASH_VIEW_ROLES, fail } from '../_shared';

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, TAB_MODULES.cce, { legacyRoles: DASH_VIEW_ROLES });
    const window = parseWindow(request.nextUrl.searchParams, todaySg());
    const data = await cached(`cce:${JSON.stringify(window)}`, () => loadCce(window));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return fail('cce', error);
  }
}
