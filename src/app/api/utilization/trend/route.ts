import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';

const MAX_DAYS = 180;

/**
 * GET /api/utilization/trend?days=30&product=CV — daily snapshot history for
 * the trend chart. Product totals come from the per-product ZZ_TOTAL rollups;
 * product=ALL sums them per day. `earliest` is the oldest snapshot date in
 * the scope (any age), or null when there is none.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'utilization', {
      legacyRoles: ['super_admin', 'branch_manager', 'finance'],
    });

    const daysRaw = Number(request.nextUrl.searchParams.get('days') ?? 30);
    const days = Number.isFinite(daysRaw) ? Math.min(Math.max(Math.trunc(daysRaw), 1), MAX_DAYS) : 30;
    const product = (request.nextUrl.searchParams.get('product') ?? 'ALL').slice(0, 25);

    const pool = await getReadPool();
    const req = pool.request().input('days', sql.Int, days);
    let where = "subgroup = 'ZZ_TOTAL'";
    if (product !== 'ALL') {
      where += ' AND product = @product';
      req.input('product', sql.NVarChar(25), product);
    }
    const result = await req.query(`
      SELECT snapshot_date,
             SUM(total_count) AS total,
             SUM(mx_hired_count) AS mxHired,
             SUM(fo_replacement_count) + SUM(fo_short_term_count) AS foAdjustment,
             SUM(committed_count) AS committed,
             SUM(utilized_count) AS utilized
      FROM fc_utilization_snapshots
      WHERE ${where}
        AND snapshot_date >= DATEADD(DAY, -@days, CAST(GETDATE() AS DATE))
      GROUP BY snapshot_date
      ORDER BY snapshot_date
    `);

    const data = (result.recordset as Array<{ snapshot_date: Date; total: number; mxHired: number; foAdjustment: number; committed: number; utilized: number }>).map((r) => ({
      date: new Date(r.snapshot_date).toISOString().slice(0, 10),
      total: r.total,
      mxHired: r.mxHired,
      foAdjustment: r.foAdjustment,
      committed: r.committed,
      utilized: r.utilized,
      mxRate: r.total > 0 ? parseFloat(((r.mxHired / r.total) * 100).toFixed(1)) : 0,
      combinedRate: r.total > 0 ? parseFloat(((r.utilized / r.total) * 100).toFixed(1)) : 0,
    }));

    // Oldest snapshot in this scope (any age) — lets the page offer the
    // 90-day range only when there is history beyond 30 days. Additive field.
    const firstReq = pool.request();
    if (product !== 'ALL') firstReq.input('product', sql.NVarChar(25), product);
    const first = await firstReq.query(`SELECT MIN(snapshot_date) AS earliest FROM fc_utilization_snapshots WHERE ${where}`);
    const earliestRaw = (first.recordset[0] as { earliest: Date | null } | undefined)?.earliest ?? null;
    const earliest = earliestRaw ? new Date(earliestRaw).toISOString().slice(0, 10) : null;

    return NextResponse.json({ success: true, data, earliest });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : String(error);
    if (/fc_utilization_snapshots/i.test(message) && /invalid object/i.test(message)) {
      return NextResponse.json(
        { success: false, error: 'Trend history is not set up yet. Run scripts/add-utilization-snapshots.ts.', code: 'NOT_MIGRATED' },
        { status: 500 },
      );
    }
    console.error('[utilization] trend failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load trend' }, { status: 500 });
  }
}
