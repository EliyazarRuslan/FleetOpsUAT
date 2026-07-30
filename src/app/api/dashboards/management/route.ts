import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';
import { dateRange, formatBucketLabel, periodBucket } from '@/server/dashboards/period';
import type {
  ApiResponse,
  BucketCount,
  DashboardFilters,
  DashboardPeriod,
  LabelCount,
  ManagementPayload,
} from '@/server/dashboards/types';

/**
 * GET /api/dashboards/management
 *
 * Module J (Wave 1) executive roll-up for management. Aggregates operational
 * volume, cost, fleet posture, job posture, incentives, and billable value
 * over a `{from, to, period}` window. Restricted to leadership / finance roles.
 *
 * Bands (run in parallel):
 *   - runRate:       jobs created per period bucket within the range
 *   - cost:          customer charges + tow cost + workshop quotations + total
 *   - vehicleStatus: current vehicle_statuses grouped by code
 *   - jobStatus:     jobs in range grouped by status
 *   - incentives:    fc_incentives in range reduced to total/pending/approved/paid
 *   - billsValue:    customer bills grouped by status, carrying SUM(total_amount)
 *
 * Responses are cached in-process for 60s, keyed by the resolved filter combo
 * (period + the actual {from,to} window + branch), following the aggregate
 * dashboard pattern in /api/workshop/summary.
 *
 * SECURITY: all date inputs are passed as parameterized `sql.Date` values; the
 * only raw-interpolated SQL fragment is the bucket expression, which is built
 * from the hardcoded `'created_at'` identifier — never from user input.
 */

const VALID_PERIODS: readonly DashboardPeriod[] = ['day', 'week', 'month'];

const CACHE_MS = 60_000;

interface CacheEntry {
  payload: ManagementPayload;
  at: number;
}

// Keyed by the resolved filter combo so distinct windows do not collide.
const cache = new Map<string, CacheEntry>();

/** Parse + sanitise the incoming query string into typed filters. */
function parseFilters(request: NextRequest): DashboardFilters {
  const sp = request.nextUrl.searchParams;
  const rawPeriod = sp.get('period');
  const period: DashboardPeriod = VALID_PERIODS.includes(
    rawPeriod as DashboardPeriod,
  )
    ? (rawPeriod as DashboardPeriod)
    : 'month';

  const from = sp.get('from') ?? undefined;
  const to = sp.get('to') ?? undefined;
  const branch = sp.get('branch') ?? undefined;

  return { from, to, period, branch };
}

/** Coerce a possibly-null SQL aggregate cell into a finite number. */
function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

async function loadManagement(
  filters: DashboardFilters,
): Promise<ManagementPayload> {
  const pool = await getReadPool();
  const { from, to } = dateRange(filters.from, filters.to, filters.period);
  const branch = filters.branch?.trim() || null;

  // Hardcoded, trusted identifier — never user-derived (see period.ts notes).
  const bucketExpr = periodBucket(filters.period, 'created_at');

  // Optional branch scoping for the jobs-derived bands. Charges/tow/workshop/
  // bills/incentives have no branch column in the schema, so branch only
  // narrows the job run-rate and job-status bands.
  const jobBranchClause = branch ? ' AND branch_code = @branch' : '';

  const mkRequest = () => {
    const r = pool.request();
    r.input('from', sql.Date, from);
    r.input('to', sql.Date, to);
    if (branch) r.input('branch', sql.NVarChar(50), branch);
    return r;
  };

  const [
    runRateResult,
    chargesResult,
    towResult,
    workshopResult,
    vehicleStatusResult,
    jobStatusResult,
    incentivesResult,
    billsResult,
  ] = await Promise.all([
    // runRate — jobs created per period bucket within the range.
    mkRequest().query(`
      SELECT ${bucketExpr} AS bucket, COUNT(*) AS count
      FROM jobs
      WHERE created_at >= @from AND created_at < DATEADD(day, 1, @to)${jobBranchClause}
      GROUP BY ${bucketExpr}
      ORDER BY bucket ASC
    `),
    // cost.charges — SUM of customer charge amounts in range.
    mkRequest().query(`
      SELECT SUM(amount) AS total
      FROM fc_customer_charges
      WHERE created_at >= @from AND created_at < DATEADD(day, 1, @to)
    `),
    // cost.tow — SUM of tow dispatch cost in range (requested_at).
    mkRequest().query(`
      SELECT SUM(cost_amount) AS total
      FROM fc_tow_dispatches
      WHERE requested_at >= @from AND requested_at < DATEADD(day, 1, @to)
    `),
    // cost.workshop — SUM of workshop quotation amounts in range (checked_in_at).
    mkRequest().query(`
      SELECT SUM(quotation_amount) AS total
      FROM workshop_jobs
      WHERE checked_in_at >= @from AND checked_in_at < DATEADD(day, 1, @to)
    `),
    // vehicleStatus — current fleet posture grouped by status code.
    pool.request().query(`
      SELECT code AS label, COUNT(*) AS count
      FROM vehicle_statuses
      WHERE is_current = 1
      GROUP BY code
      ORDER BY count DESC
    `),
    // jobStatus — jobs in range grouped by status.
    mkRequest().query(`
      SELECT status AS label, COUNT(*) AS count
      FROM jobs
      WHERE created_at >= @from AND created_at < DATEADD(day, 1, @to)${jobBranchClause}
      GROUP BY status
      ORDER BY count DESC
    `),
    // incentives — in range grouped by status (earned_at), reduced below.
    mkRequest().query(`
      SELECT status, SUM(amount) AS total
      FROM fc_incentives
      WHERE earned_at >= @from AND earned_at < DATEADD(day, 1, @to)
      GROUP BY status
    `),
    // billsValue — bills grouped by status, carrying SUM(total_amount) as value.
    pool.request().query(`
      SELECT status AS label, SUM(total_amount) AS value
      FROM fc_customer_bills
      GROUP BY status
      ORDER BY value DESC
    `),
  ]);

  const runRate: BucketCount[] = runRateResult.recordset.map(
    (r: Record<string, unknown>) => ({
      bucket: formatBucketLabel(new Date(r.bucket as string), filters.period),
      count: num(r.count),
    }),
  );

  const chargesTotal = num(chargesResult.recordset[0]?.total);
  const towTotal = num(towResult.recordset[0]?.total);
  const workshopTotal = num(workshopResult.recordset[0]?.total);
  const cost = {
    charges: chargesTotal,
    tow: towTotal,
    workshop: workshopTotal,
    total: chargesTotal + towTotal + workshopTotal,
  };

  const vehicleStatus: LabelCount[] = vehicleStatusResult.recordset.map(
    (r: Record<string, unknown>) => ({
      label: String(r.label ?? 'Unknown'),
      count: num(r.count),
    }),
  );

  const jobStatus: LabelCount[] = jobStatusResult.recordset.map(
    (r: Record<string, unknown>) => ({
      label: String(r.label ?? 'Unknown'),
      count: num(r.count),
    }),
  );

  // Reduce incentive status buckets into the fixed payload shape. `total` is
  // the sum across every status; the named buckets map a handful of common
  // status codes (case-insensitive) onto their slots.
  const incentives = incentivesResult.recordset.reduce(
    (acc, r: Record<string, unknown>) => {
      const amount = num(r.total);
      const status = String(r.status ?? '').toUpperCase();
      acc.total += amount;
      if (status === 'PENDING') acc.pending += amount;
      else if (status === 'APPROVED') acc.approved += amount;
      else if (status === 'PAID') acc.paid += amount;
      return acc;
    },
    { total: 0, pending: 0, approved: 0, paid: 0 },
  );

  // Per ManagementPayload, billsValue is LabelCount[]; the monetary value rides
  // in the `count` field (UI treats it as the bill value for that status).
  const billsValue: LabelCount[] = billsResult.recordset.map(
    (r: Record<string, unknown>) => ({
      label: String(r.label ?? 'Unknown'),
      count: num(r.value),
    }),
  );

  return {
    runRate,
    cost,
    vehicleStatus,
    jobStatus,
    incentives,
    billsValue,
  };
}

// react-doctor-disable-next-line react-doctor/nextjs-no-side-effect-in-get-handler -- the only "side effect" is an in-process response memo (cache.set); it stores derived read-only data, mutates no domain state, and is safe to trigger via prefetch/CSRF
export async function GET(
  request: NextRequest,
): Promise<NextResponse<ApiResponse<ManagementPayload>>> {
  try {
    await requireModuleView(request, 'dashboards-management', {
      legacyRoles: ['super_admin', 'branch_manager', 'finance'],
    });

    const filters = parseFilters(request);

    // Cache key built from the parsed filters so distinct windows are isolated.
    const cacheKey = JSON.stringify(filters);
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_MS) {
      return NextResponse.json(
        { success: true, data: hit.payload },
        { headers: { 'Cache-Control': 'private, max-age=30' } },
      );
    }

    const payload = await loadManagement(filters);
    cache.set(cacheKey, { payload, at: Date.now() });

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
    console.error('[dashboards/management] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load management dashboard' },
      { status: 500 },
    );
  }
}
