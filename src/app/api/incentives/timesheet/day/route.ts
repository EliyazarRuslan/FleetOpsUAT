import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getTimesheetEmployee } from '@/server/timesheet/timesheet';
import { getDayReceipt } from '@/server/timesheet/daySubmissions';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'finance'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/incentives/timesheet/day?mobileUserId=&date=YYYY-MM-DD
 *
 * One employee's itemised receipt for one day (`DayReceipt`): the job
 * reports, the Daily WD / Saturday lines earned on assigned jobs, the roster
 * duty line, every deduction attached to those lines and the day totals.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'incentives', { legacyRoles: READ_ROLES });

    const url = new URL(request.url);
    const mobileUserId = url.searchParams.get('mobileUserId') ?? '';
    const date = url.searchParams.get('date') ?? '';

    if (!mobileUserId || mobileUserId.length > 100 || !DATE_RE.test(date)) {
      return NextResponse.json(
        { success: false, error: 'mobileUserId and date=YYYY-MM-DD are required' },
        { status: 400 },
      );
    }

    const employee = await getTimesheetEmployee(mobileUserId);
    if (!employee) {
      return NextResponse.json({ success: false, error: 'Employee not found' }, { status: 404 });
    }

    const data = await getDayReceipt(mobileUserId, employee.email, date);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[incentives/timesheet/day]', error);
    return NextResponse.json({ success: false, error: 'Failed to load day receipt' }, { status: 500 });
  }
}
