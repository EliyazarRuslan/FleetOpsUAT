import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import {
  getTimesheet,
  getMobileClaimAmounts,
  listIncentiveRows,
  isValidMonth,
} from '@/server/timesheet/timesheet';
import { computeAutoIncentives } from '@/server/timesheet/autoIncentives';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'finance'];

/**
 * GET /api/incentives/timesheet?mobileUserId=&month=YYYY-MM
 *
 * One employee's monthly OT + incentive timesheet, assembled from the
 * detailing and recovery mobile reports (plus manual adjustments).
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'incentives', { legacyRoles: READ_ROLES });

    const url = new URL(request.url);
    const mobileUserId = url.searchParams.get('mobileUserId') ?? '';
    const month = url.searchParams.get('month') ?? '';

    if (!mobileUserId || mobileUserId.length > 100 || !isValidMonth(month)) {
      return NextResponse.json(
        { success: false, error: 'mobileUserId and month=YYYY-MM are required' },
        { status: 400 },
      );
    }

    const data = await getTimesheet(mobileUserId, month);
    if (!data) {
      return NextResponse.json({ success: false, error: 'Employee not found' }, { status: 404 });
    }
    const [incentiveRows, otTrips] = await Promise.all([
      listIncentiveRows(data.employee.email, month),
      getMobileClaimAmounts(mobileUserId, data.employee.email, month),
    ]);
    // Auto amounts derive from the timesheet's own day aggregates (Detailing
    // ×$2, Daily WD, Saturday, KPI) so they always match the grid columns;
    // only the OT-trip figures still come from the mobile claim rows. One set
    // per incentive table: DETAILING vs RECOVERY (CRSR/breakdown jobs).
    const mobileAmounts = computeAutoIncentives(data.days, otTrips);
    return NextResponse.json({ success: true, data: { ...data, incentiveRows, mobileAmounts } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[incentives/timesheet]', error);
    return NextResponse.json({ success: false, error: 'Failed to load timesheet' }, { status: 500 });
  }
}
