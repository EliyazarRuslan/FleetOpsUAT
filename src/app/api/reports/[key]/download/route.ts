import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getReport } from '@/server/reports';
import { buildWorkbook } from '@/server/reports/workbook';
import { parseReportRange } from '@/server/reports/query';
import { REPORTS_EXPORT_ACTION, REPORTS_MODULE, REPORT_ROLES } from '@/server/reports/access';

/**
 * GET /api/reports/[key]/download?from=&to= — build one report and stream it
 * back as an xlsx workbook. `key` is validated against the registry, so no
 * caller-supplied string ever reaches a query.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ key: string }> },
) {
  try {
    const { key } = await params;
    const report = getReport(key);
    if (!report) {
      return NextResponse.json({ success: false, error: `Unknown report: ${key}` }, { status: 404 });
    }

    await requireModuleAction(request, REPORTS_MODULE, REPORTS_EXPORT_ACTION, { legacyRoles: REPORT_ROLES });

    const parsed = parseReportRange(request.nextUrl.searchParams);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid date range' },
        { status: 400 },
      );
    }

    const { sheets } = await report.build(parsed.data);
    const buffer = await buildWorkbook(sheets);
    const filename = `fleetops-${report.key}-${parsed.data.from}-${parsed.data.to}.xlsx`;

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[reports] download failed:', error);
    return NextResponse.json({ success: false, error: 'Report generation failed' }, { status: 500 });
  }
}
