import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { listTimesheetEmployees, isValidMonth } from '@/server/timesheet/timesheet';
import type { Role } from '@/types/auth';
import { withoutServiceAccounts } from '@/server/people/serviceAccounts';

const READ_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'finance'];

/**
 * GET /api/incentives/timesheet/employees?month=YYYY-MM
 *
 * Active mobile crew for the timesheet employee picker, each with the selected
 * month's report count so payroll can see at a glance who has activity.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'incentives', { legacyRoles: READ_ROLES });

    const month = new URL(request.url).searchParams.get('month') ?? '';
    if (!isValidMonth(month)) {
      return NextResponse.json({ success: false, error: 'month=YYYY-MM is required' }, { status: 400 });
    }

    // Service / test logins never appear in a people picker.
    const data = withoutServiceAccounts(await listTimesheetEmployees(month), (e) => ({ email: e.email, name: e.name }));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[incentives/timesheet/employees]', error);
    return NextResponse.json({ success: false, error: 'Failed to load employees' }, { status: 500 });
  }
}
