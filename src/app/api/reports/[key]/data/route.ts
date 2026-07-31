import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReport } from '@/server/reports';
import { parseReportRange } from '@/server/reports/query';
import { REPORTS_MODULE, REPORT_ROLES } from '@/server/reports/access';

/** Rows per sheet the JSON payload will carry. A dashboard reads aggregates and
 *  a scrollable table, neither of which needs the whole detail sheet; the xlsx
 *  download stays the route for the complete data. Truncated sheets say so. */
const MAX_JSON_ROWS = 1000;

/**
 * GET /api/reports/[key]/data?from=&to= — the same sheets the xlsx download
 * builds, as JSON, plus the report's `viz` so the client knows how to chart
 * them. Both routes call the registry's `build()`, so the dashboard and the
 * workbook cannot show different numbers.
 *
 * Reading a dashboard is a view, not an export, so this gates on the module's
 * view permission rather than the export action.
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

    await requireModuleView(request, REPORTS_MODULE, { legacyRoles: REPORT_ROLES });

    const parsed = parseReportRange(request.nextUrl.searchParams);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid date range' },
        { status: 400 },
      );
    }

    const { sheets } = await report.build(parsed.data);

    return NextResponse.json(
      {
        success: true,
        key: report.key,
        label: report.label,
        description: report.description,
        group: report.group,
        from: parsed.data.from,
        to: parsed.data.to,
        viz: report.viz ?? null,
        sheets: sheets.map((sheet) => ({
          name: sheet.name,
          columns: sheet.columns,
          rows: sheet.rows.slice(0, MAX_JSON_ROWS),
          ...(sheet.rows.length > MAX_JSON_ROWS ? { truncated: true } : {}),
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[reports] dashboard data failed:', error);
    return NextResponse.json({ success: false, error: 'Report generation failed' }, { status: 500 });
  }
}
