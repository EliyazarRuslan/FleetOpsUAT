import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getDaySubmissions } from '@/server/timesheet/daySubmissions';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'finance'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/incentives/timesheet/day?mobileUserId=&date=YYYY-MM-DD
 *
 * One employee's job submissions for one day — the detailing/recovery reports
 * (with their claim figures) behind that day's record-sheet row.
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

    const data = await getDaySubmissions(mobileUserId, date);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[incentives/timesheet/day]', error);
    return NextResponse.json({ success: false, error: 'Failed to load day submissions' }, { status: 500 });
  }
}
