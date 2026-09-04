import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { listIncentiveRows, isValidMonth } from '@/server/timesheet/timesheet';
import { loadLedgerMonth, ledgerMonthNet } from '@/server/timesheet/ledgerMonth';
import { buildPulse, futureRosterDuty, previousMonthOf } from '@/server/timesheet/pulse';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'finance'];

/**
 * GET /api/incentives/timesheet?mobileUserId=&month=YYYY-MM
 *
 * One employee's monthly OT + incentive timesheet, assembled from the
 * detailing and recovery mobile reports (plus manual adjustments), with the
 * Earnings Ledger additions: CCE assignments, Breakdown Roster duty,
 * per-line deductions, per-category AUTO amounts and the Earnings Pulse.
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

    const current = await loadLedgerMonth(mobileUserId, month);
    if (!current) {
      return NextResponse.json({ success: false, error: 'Employee not found' }, { status: 404 });
    }
    const { timesheet, auto } = current;
    const [incentiveRows, previous] = await Promise.all([
      listIncentiveRows(timesheet.employee.email, month),
      // Pulse delta vs the previous month — a missing month is simply "no comparison".
      loadLedgerMonth(mobileUserId, previousMonthOf(month)).catch((e) => {
        console.error('[incentives/timesheet] previous month failed:', e);
        return null;
      }),
    ]);
    // AUTO amounts derive from the timesheet's own day aggregates (Detailing
    // ×$2, Daily WD / Saturday on ASSIGNED jobs, KPI, roster duty on RECOVERY,
    // deductions per table) so they always match the grid; only the OT-trip
    // figures come from the mobile claim rows.
    const pulse = buildPulse(
      timesheet.days,
      auto,
      month,
      futureRosterDuty(timesheet.days),
      previous ? ledgerMonthNet(previous) : null,
    );
    return NextResponse.json({
      success: true,
      data: { ...timesheet, incentiveRows, mobileAmounts: auto, pulse },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[incentives/timesheet]', error);
    return NextResponse.json({ success: false, error: 'Failed to load timesheet' }, { status: 500 });
  }
}
