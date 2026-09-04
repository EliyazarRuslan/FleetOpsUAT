/** GET /api/management-dashboard/jobs?month=&from=&to=&grain=&cat= → DailyJobsPayload. */
import { NextRequest, NextResponse } from 'next/server';
import { TAB_MODULES } from '@/lib/managementDashboard/types';
import { todaySg } from '@/lib/sgTime';
import { requireModuleView } from '@/server/accessControl';
import { cached } from '@/server/managementDashboard/cache';
import { parseWindow } from '@/server/managementDashboard/filters';
import { loadDailyJobs } from '@/server/managementDashboard/jobs';
import { DASH_VIEW_ROLES, fail } from '../_shared';

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, TAB_MODULES.jobs, { legacyRoles: DASH_VIEW_ROLES });
    const window = parseWindow(request.nextUrl.searchParams, todaySg());
    const data = await cached(`jobs:${JSON.stringify(window)}`, () => loadDailyJobs(window));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return fail('jobs', error);
  }
}
