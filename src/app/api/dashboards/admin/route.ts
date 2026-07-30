import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';
import { dateRange } from '@/server/dashboards/period';
import type {
  AdminPayload,
  ApiResponse,
  LabelCount,
  LabelCountValue,
} from '@/server/dashboards/types';

/**
 * GET /api/dashboards/admin
 *
 * Module J (Wave 1) — Admin / bill-request status dashboard. Surfaces the
 * finance/back-office view over the Module F billing tables:
 *
 *   - billsByStatus:   bill counts + summed value grouped by status (all-time)
 *   - aging:           outstanding (non-PAID) bill counts bucketed by age
 *                      (0-7 / 8-30 / 31-60 / >60 days since created_at)
 *   - claimsByStatus:  claim counts grouped by status (all-time)
 *   - chargesByStatus: charge counts + summed value grouped by status (all-time)
 *   - avgApproveHrs:   mean submitted_at → approved_at latency in hours
 *
 * The aggregates are predominantly all-time. An optional `from`/`to` query
 * window is accepted and applied ONLY to the time-bounded approval-latency
 * metric, so the dashboard can scope "how fast are we approving right now"
 * without distorting the headline status/aging counts.
 *
 * AuthZ: super_admin | branch_manager | finance.
 * Caching: 60s in-process + `Cache-Control: private, max-age=30`.
 *
 * Pattern mirrors /api/workshop/summary (getReadPool + Promise.all + the
 * shared ApiResponse envelope).
 */

let cache: { payload: AdminPayload; at: number } | null = null;
const CACHE_MS = 60_000;

/** Statuses considered fully settled and therefore excluded from aging. */
const SETTLED_STATUS = 'PAID';

interface BillStatusRow {
  status: string | null;
  count: number;
  value: number | null;
}

interface AgingRow {
  d0_7: number | null;
  d8_30: number | null;
  d31_60: number | null;
  d60p: number | null;
}

interface ClaimStatusRow {
  status: string | null;
  count: number;
}

interface ChargeStatusRow {
  status: string | null;
  count: number;
  value: number | null;
}

interface AvgApproveRow {
  avg_hours: number | null;
}

async function loadAdmin(from: Date, to: Date): Promise<AdminPayload> {
  const pool = await getReadPool();

  const [
    billsResult,
    agingResult,
    claimsResult,
    chargesResult,
    avgApproveResult,
  ] = await Promise.all([
    // billsByStatus — all-time counts + summed value per status.
    pool.request().query(`
      SELECT status, COUNT(*) AS count, SUM(total_amount) AS value
      FROM fc_customer_bills
      GROUP BY status
      ORDER BY count DESC
    `),
    // aging — outstanding (non-PAID) bills bucketed by days since created_at.
    pool
      .request()
      .input('settled', sql.VarChar(20), SETTLED_STATUS)
      .query(`
        SELECT
          SUM(CASE WHEN DATEDIFF(day, created_at, GETDATE()) <= 7 THEN 1 ELSE 0 END) AS d0_7,
          SUM(CASE WHEN DATEDIFF(day, created_at, GETDATE()) BETWEEN 8 AND 30 THEN 1 ELSE 0 END) AS d8_30,
          SUM(CASE WHEN DATEDIFF(day, created_at, GETDATE()) BETWEEN 31 AND 60 THEN 1 ELSE 0 END) AS d31_60,
          SUM(CASE WHEN DATEDIFF(day, created_at, GETDATE()) > 60 THEN 1 ELSE 0 END) AS d60p
        FROM fc_customer_bills
        WHERE status <> @settled
      `),
    // claimsByStatus — all-time counts per status.
    pool.request().query(`
      SELECT status, COUNT(*) AS count
      FROM fc_customer_claims
      GROUP BY status
      ORDER BY count DESC
    `),
    // chargesByStatus — all-time counts + summed value per status.
    pool.request().query(`
      SELECT status, COUNT(*) AS count, SUM(amount) AS value
      FROM fc_customer_charges
      GROUP BY status
      ORDER BY count DESC
    `),
    // avgApproveHrs — mean submit→approve latency over the requested window.
    pool
      .request()
      .input('from', sql.DateTime2, from)
      .input('to', sql.DateTime2, to)
      .query(`
        SELECT AVG(CAST(DATEDIFF(hour, submitted_at, approved_at) AS FLOAT)) AS avg_hours
        FROM fc_customer_bills
        WHERE approved_at IS NOT NULL
          AND submitted_at IS NOT NULL
          AND approved_at >= @from
          AND approved_at <= @to
      `),
  ]);

  const billsByStatus: LabelCountValue[] = (
    billsResult.recordset as BillStatusRow[]
  ).map((r) => ({
    label: r.status ?? 'UNKNOWN',
    count: Number(r.count ?? 0),
    value: Number(r.value ?? 0),
  }));

  const agingRow = (agingResult.recordset as AgingRow[])[0];
  const aging: AdminPayload['aging'] = {
    d0_7: Number(agingRow?.d0_7 ?? 0),
    d8_30: Number(agingRow?.d8_30 ?? 0),
    d31_60: Number(agingRow?.d31_60 ?? 0),
    d60p: Number(agingRow?.d60p ?? 0),
  };

  const claimsByStatus: LabelCount[] = (
    claimsResult.recordset as ClaimStatusRow[]
  ).map((r) => ({
    label: r.status ?? 'UNKNOWN',
    count: Number(r.count ?? 0),
  }));

  const chargesByStatus: LabelCountValue[] = (
    chargesResult.recordset as ChargeStatusRow[]
  ).map((r) => ({
    label: r.status ?? 'UNKNOWN',
    count: Number(r.count ?? 0),
    value: Number(r.value ?? 0),
  }));

  const avgApproveHrs = Number(
    (avgApproveResult.recordset as AvgApproveRow[])[0]?.avg_hours ?? 0,
  );

  return { billsByStatus, aging, claimsByStatus, chargesByStatus, avgApproveHrs };
}

export async function GET(
  request: NextRequest,
): Promise<NextResponse<ApiResponse<AdminPayload>>> {
  try {
    await requireModuleView(request, 'dashboards-admin', {
      legacyRoles: ['super_admin', 'branch_manager', 'finance'],
    });

    if (cache && Date.now() - cache.at < CACHE_MS) {
      return NextResponse.json(
        { success: true, data: cache.payload },
        { headers: { 'Cache-Control': 'private, max-age=30' } },
      );
    }

    // `from`/`to` only scope the time-bounded approval-latency metric.
    const params = request.nextUrl.searchParams;
    const { from, to } = dateRange(
      params.get('from') ?? undefined,
      params.get('to') ?? undefined,
    );

    const payload = await loadAdmin(from, to);
    cache = { payload, at: Date.now() };

    return NextResponse.json(
      { success: true, data: payload },
      { headers: { 'Cache-Control': 'private, max-age=30' } },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status },
      );
    }
    console.error('[dashboards/admin] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load admin dashboard' },
      { status: 500 },
    );
  }
}
