import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { currentMonthRange, reportCatalog } from '@/server/reports';
import { REPORTS_MODULE, REPORT_ROLES } from '@/server/reports/access';

/**
 * GET /api/reports — the report registry (key, group, label, description) plus
 * the default date range the page opens on. Builders never cross the wire;
 * downloads go through /api/reports/[key]/download.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, REPORTS_MODULE, { legacyRoles: REPORT_ROLES });

    return NextResponse.json({
      success: true,
      data: { reports: reportCatalog(), defaultRange: currentMonthRange() },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[reports] registry failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load reports' }, { status: 500 });
  }
}
