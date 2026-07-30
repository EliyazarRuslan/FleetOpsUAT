import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';
import {
  dateRange,
  formatBucketLabel,
  periodBucket,
} from '@/server/dashboards/period';
import type {
  ApiResponse,
  BucketCount,
  DashboardFilters,
  DashboardPeriod,
  DriverPerformance,
  LabelCount,
  TrafficRecoveryPayload,
} from '@/server/dashboards/types';

/**
 * GET /api/dashboards/traffic-recovery
 *
 * Module J (Wave 1) — Traffic / Driver / Recovery analytics.
 *
 * Aggregates (all scoped to the resolved {from,to} window, parameterized as
 * @from/@to; `branch` is applied only where a branch column exists directly):
 *   - volumeTrend:     jobs count per period bucket of scheduled_start_at
 *   - drivers:         per-coordinator job + completed counts, LEFT-merged in
 *                      JS with fc_incentives earned (by driver_name)
 *   - recoveryByStatus breakdown_cases grouped by recovery_status
 *   - recoveryByType:  breakdown_cases grouped by incident_type (+ urgency)
 *   - avgRecoveryHrs:  AVG(DATEDIFF(hour, reported_at, resolved_at)) resolved
 *   - jobStatus:       jobs grouped by status
 *   - movementTrend:   vehicle_statuses count per period bucket of refreshed_at
 *   - pendingNew:      pending job count + jobs created in the last 24h
 *
 * Roles: super_admin, branch_manager, traffic_controller, rental_officer,
 *        recovery_team.
 *
 * Responses are cached in-process for 30s keyed by the resolved filters
 * (same shape as /api/workshop/summary), with `Cache-Control: private,
 * max-age=30` on the wire.
 */

const VALID_PERIODS: readonly DashboardPeriod[] = ['day', 'week', 'month'];

const CACHE_MS = 30_000;

interface CacheEntry {
  payload: TrafficRecoveryPayload;
  at: number;
}

// Keyed by the resolved filter signature (period|fromIso|toIso|branch).
const cache = new Map<string, CacheEntry>();

function parsePeriod(raw: string | null): DashboardPeriod {
  if (raw && (VALID_PERIODS as readonly string[]).includes(raw)) {
    return raw as DashboardPeriod;
  }
  return 'day';
}

function cacheKey(filters: DashboardFilters, from: Date, to: Date): string {
  return [
    filters.period,
    from.toISOString(),
    to.toISOString(),
    filters.branch ?? '',
  ].join('|');
}

/** A bucketed row from a `periodBucket` aggregate. */
interface RawBucketRow {
  bucket: Date | string;
  count: number;
}

/** A grouped driver row from the jobs aggregate. */
interface RawDriverRow {
  name: string;
  jobs: number;
  completed: number;
}

/** A grouped incentive row from fc_incentives. */
interface RawIncentiveRow {
  name: string;
  earned: number;
}

function toBucketCounts(
  rows: RawBucketRow[],
  period: DashboardPeriod,
): BucketCount[] {
  return rows.map((r) => ({
    bucket: formatBucketLabel(new Date(r.bucket), period),
    count: Number(r.count ?? 0),
  }));
}

function toLabelCounts(
  rows: Array<{ label: unknown; count: number }>,
  fallback: string,
): LabelCount[] {
  return rows.map((r) => ({
    label: r.label == null || r.label === '' ? fallback : String(r.label),
    count: Number(r.count ?? 0),
  }));
}

async function loadPayload(
  filters: DashboardFilters,
  from: Date,
  to: Date,
): Promise<TrafficRecoveryPayload> {
  const pool = await getReadPool();
  const { period, branch } = filters;

  // Branch filtering: `jobs` carries a branch_code column directly. Other
  // tables (breakdown_cases, vehicle_statuses, fc_incentives) have no branch
  // column, so the branch filter is intentionally scoped to job-based queries.
  const jobBranchClause = branch ? 'AND branch_code = @branch' : '';

  // `periodBucket` interpolates a HARDCODED column identifier (never user
  // input); all values are bound via .input() below.
  const volumeBucket = periodBucket(period, 'scheduled_start_at');
  const movementBucket = periodBucket(period, 'refreshed_at');

  // Each query gets its own request — a single request runs one statement.
  const bindRange = (
    r: ReturnType<sql.ConnectionPool['request']>,
  ): ReturnType<sql.ConnectionPool['request']> => {
    r.input('from', sql.DateTime2, from);
    r.input('to', sql.DateTime2, to);
    if (branch) r.input('branch', sql.NVarChar(50), branch);
    return r;
  };

  const [
    volumeResult,
    driversResult,
    incentivesResult,
    recoveryStatusResult,
    recoveryTypeResult,
    avgRecoveryResult,
    jobStatusResult,
    movementResult,
    pendingResult,
    newResult,
  ] = await Promise.all([
    // volumeTrend
    bindRange(pool.request()).query(`
      SELECT ${volumeBucket} AS bucket, COUNT(*) AS count
      FROM jobs
      WHERE scheduled_start_at IS NOT NULL
        AND scheduled_start_at >= @from
        AND scheduled_start_at <= @to
        ${jobBranchClause}
      GROUP BY ${volumeBucket}
      ORDER BY bucket ASC
    `),
    // drivers (jobs grouped by coordinator_name)
    bindRange(pool.request()).query(`
      SELECT coordinator_name AS name,
             COUNT(*) AS jobs,
             SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed
      FROM jobs
      WHERE coordinator_name IS NOT NULL
        AND scheduled_start_at IS NOT NULL
        AND scheduled_start_at >= @from
        AND scheduled_start_at <= @to
        ${jobBranchClause}
      GROUP BY coordinator_name
      ORDER BY jobs DESC
    `),
    // incentives earned per driver in range (merged into drivers in JS)
    bindRange(pool.request()).query(`
      SELECT driver_name AS name, SUM(amount) AS earned
      FROM fc_incentives
      WHERE earned_at >= @from
        AND earned_at <= @to
      GROUP BY driver_name
    `),
    // recoveryByStatus
    bindRange(pool.request()).query(`
      SELECT recovery_status AS label, COUNT(*) AS count
      FROM breakdown_cases
      WHERE reported_at >= @from
        AND reported_at <= @to
      GROUP BY recovery_status
      ORDER BY count DESC
    `),
    // recoveryByType (incident_type + urgency)
    bindRange(pool.request()).query(`
      SELECT incident_type AS incidentType, urgency AS urgency, COUNT(*) AS count
      FROM breakdown_cases
      WHERE reported_at >= @from
        AND reported_at <= @to
      GROUP BY incident_type, urgency
      ORDER BY count DESC
    `),
    // avgRecoveryHrs
    bindRange(pool.request()).query(`
      SELECT AVG(CAST(DATEDIFF(hour, reported_at, resolved_at) AS FLOAT)) AS avgHrs
      FROM breakdown_cases
      WHERE resolved_at IS NOT NULL
        AND reported_at >= @from
        AND reported_at <= @to
    `),
    // jobStatus
    bindRange(pool.request()).query(`
      SELECT status AS label, COUNT(*) AS count
      FROM jobs
      WHERE scheduled_start_at IS NOT NULL
        AND scheduled_start_at >= @from
        AND scheduled_start_at <= @to
        ${jobBranchClause}
      GROUP BY status
      ORDER BY count DESC
    `),
    // movementTrend (vehicle_statuses.refreshed_at — verified column)
    bindRange(pool.request()).query(`
      SELECT ${movementBucket} AS bucket, COUNT(*) AS count
      FROM vehicle_statuses
      WHERE refreshed_at >= @from
        AND refreshed_at <= @to
      GROUP BY ${movementBucket}
      ORDER BY bucket ASC
    `),
    // pendingNew.pending — open PENDING jobs in range
    bindRange(pool.request()).query(`
      SELECT COUNT(*) AS count
      FROM jobs
      WHERE status = 'PENDING'
        AND scheduled_start_at IS NOT NULL
        AND scheduled_start_at >= @from
        AND scheduled_start_at <= @to
        ${jobBranchClause}
    `),
    // pendingNew.new — jobs created in the last 24h
    bindRange(pool.request()).query(`
      SELECT COUNT(*) AS count
      FROM jobs
      WHERE created_at >= DATEADD(hour, -24, GETDATE())
        ${jobBranchClause}
    `),
  ]);

  const volumeTrend = toBucketCounts(
    volumeResult.recordset as RawBucketRow[],
    period,
  );

  const driverRows = driversResult.recordset as RawDriverRow[];
  const incentiveRows = incentivesResult.recordset as RawIncentiveRow[];
  const earnedByName = new Map<string, number>();
  for (const row of incentiveRows) {
    if (row.name != null) {
      earnedByName.set(String(row.name), Number(row.earned ?? 0));
    }
  }
  const drivers: DriverPerformance[] = driverRows.map((r) => {
    const name = String(r.name);
    return {
      name,
      jobs: Number(r.jobs ?? 0),
      completed: Number(r.completed ?? 0),
      earned: earnedByName.get(name) ?? 0,
    };
  });

  const recoveryByStatus = toLabelCounts(
    recoveryStatusResult.recordset as Array<{ label: unknown; count: number }>,
    'Unspecified',
  );

  const recoveryByType: LabelCount[] = (
    recoveryTypeResult.recordset as Array<{
      incidentType: unknown;
      urgency: unknown;
      count: number;
    }>
  ).map((r) => {
    const type =
      r.incidentType == null || r.incidentType === ''
        ? 'Unspecified'
        : String(r.incidentType);
    const urgency =
      r.urgency == null || r.urgency === '' ? '' : ` (${String(r.urgency)})`;
    return { label: `${type}${urgency}`, count: Number(r.count ?? 0) };
  });

  const avgHrsRaw = (avgRecoveryResult.recordset[0] as { avgHrs: number | null })
    ?.avgHrs;
  const avgRecoveryHrs = avgHrsRaw == null ? 0 : Math.round(Number(avgHrsRaw));

  const jobStatus = toLabelCounts(
    jobStatusResult.recordset as Array<{ label: unknown; count: number }>,
    'UNKNOWN',
  );

  const movementTrend = toBucketCounts(
    movementResult.recordset as RawBucketRow[],
    period,
  );

  const pendingNew = {
    pending: Number(
      (pendingResult.recordset[0] as { count: number })?.count ?? 0,
    ),
    new: Number((newResult.recordset[0] as { count: number })?.count ?? 0),
  };

  return {
    volumeTrend,
    drivers,
    recoveryByStatus,
    recoveryByType,
    avgRecoveryHrs,
    jobStatus,
    movementTrend,
    pendingNew,
  };
}

// react-doctor-disable-next-line react-doctor/nextjs-no-side-effect-in-get-handler -- in-process response memo only (cache.set of derived read-only data); no domain state changes, prefetch/CSRF-safe
export async function GET(
  request: NextRequest,
): Promise<NextResponse<ApiResponse<TrafficRecoveryPayload>>> {
  try {
    await requireModuleView(request, 'dashboards-traffic', {
      legacyRoles: [
        'super_admin',
        'branch_manager',
        'traffic_controller',
        'rental_officer',
        'recovery_team',
      ],
    });

    const url = new URL(request.url);
    const period = parsePeriod(url.searchParams.get('period'));
    const fromRaw = url.searchParams.get('from') ?? undefined;
    const toRaw = url.searchParams.get('to') ?? undefined;
    const branch = url.searchParams.get('branch') ?? undefined;

    const filters: DashboardFilters = { from: fromRaw, to: toRaw, period, branch };
    const { from, to } = dateRange(fromRaw, toRaw, period);

    const key = cacheKey(filters, from, to);
    const cached = cache.get(key);
    if (cached && Date.now() - cached.at < CACHE_MS) {
      return NextResponse.json(
        { success: true, data: cached.payload },
        { headers: { 'Cache-Control': 'private, max-age=30' } },
      );
    }

    const payload = await loadPayload(filters, from, to);
    cache.set(key, { payload, at: Date.now() });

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
    console.error('[traffic-recovery dashboard] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load traffic & recovery dashboard' },
      { status: 500 },
    );
  }
}
