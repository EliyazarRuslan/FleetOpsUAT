import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getTimesheet, isValidMonth } from '@/server/timesheet/timesheet';
import { buildTimesheetWorkbook } from '@/server/timesheet/export';
import type { Role } from '@/types/auth';

const EXPORT_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

/**
 * GET /api/incentives/timesheet/export?mobileUserId=&from=YYYY-MM&to=YYYY-MM
 *
 * Streams the employee's OT + incentive workbook — one sheet per month in
 * [from, to] (same calendar year), on the payroll department's exact template.
 * Omit `to` for a single month.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleAction(request, 'incentives', 'export', { legacyRoles: EXPORT_ROLES });

    const url = new URL(request.url);
    const mobileUserId = url.searchParams.get('mobileUserId') ?? '';
    const from = url.searchParams.get('from') ?? '';
    const to = url.searchParams.get('to') || from;

    if (!mobileUserId || mobileUserId.length > 100 || !isValidMonth(from) || !isValidMonth(to)) {
      return NextResponse.json(
        { success: false, error: 'mobileUserId, from=YYYY-MM (and optional to) are required' },
        { status: 400 },
      );
    }
    if (from.slice(0, 4) !== to.slice(0, 4) || to < from) {
      return NextResponse.json(
        { success: false, error: 'Range must be ascending within one calendar year' },
        { status: 400 },
      );
    }

    const year = Number(from.slice(0, 4));
    const months: string[] = [];
    for (let m = Number(from.slice(5)); m <= Number(to.slice(5)); m++) {
      months.push(`${year}-${String(m).padStart(2, '0')}`);
    }

    const fetched = await Promise.all(months.map((month) => getTimesheet(mobileUserId, month)));
    if (fetched.some((ts) => ts == null)) {
      return NextResponse.json({ success: false, error: 'Employee not found' }, { status: 404 });
    }
    const timesheets = fetched.filter((ts) => ts != null);

    const buffer = await buildTimesheetWorkbook(timesheets);
    const safeName = timesheets[0].employee.name.replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'employee';
    const suffix = from === to ? from : `${from}-to-${to}`;

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${safeName} OT ${suffix}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[incentives/timesheet/export]', error);
    return NextResponse.json({ success: false, error: 'Failed to export timesheet' }, { status: 500 });
  }
}
