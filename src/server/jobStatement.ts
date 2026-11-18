import { getReadPool, sql } from '@/lib/db';

/**
 * Job Statement — per-CCR allowance statement built from fc_runner_submissions
 * (one claim row per detailing job: trip allowance total, major-job claim,
 * declared expenses) joined onto the job for vehicle/company/date context.
 *
 * Shared by the mobile statement page (CCR sees their own month) and the web
 * Incentives → Job Statement tab (finance sees any CCR). Amounts are
 * DECIMAL SGD — never cents.
 */

export interface JobStatementRow {
  /** Which claim table the row came from — submissionIds are only unique per source. */
  source: 'detailing' | 'breakdown';
  submissionId: number;
  jobId: string;
  detailId: string | null;
  vehicleNumber: string | null;
  company: string | null;
  /** Planner job date (or breakdown activation date) — context only. */
  jobDate: string | null;
  /** Day the crew member completed the work — the period/chart basis. Uses
   *  the latest original visit submission, else the claim submit day, else
   *  the job date. Later amendments must not move a completed job. */
  workDate: string | null;
  submittedAt: string | null;
  numDetails: number | null;
  majorClaimTier: string | null;
  majorClaimAmount: number;
  tripAllowanceTotal: number;
  vehExpenseAmount: number;
  rplExpenseAmount: number;
  approvalStatus: string;
  ccrEmail: string | null;
  ccrName: string | null;
}

export interface JobStatementTotals {
  jobs: number;
  tripAllowance: number;
  majorClaims: number;
  expenses: number;
}

export interface JobStatement {
  rows: JobStatementRow[];
  /** Totals exclude REJECTED claims — a rejected row still lists for the record. */
  totals: JobStatementTotals;
}

export interface JobStatementFilter {
  /** Statement month "YYYY-MM" (by work date — see JobStatementRow.workDate). */
  month?: string;
  /** Inclusive date range "YYYY-MM-DD" — the week/day statement views.
   *  Provide both; ignored when `month` is set. */
  from?: string;
  to?: string;
  /** Restrict to one CCR by claim email (web tab filter). */
  ccrEmail?: string;
  /** Restrict to the calling mobile user (own statement) — matches the
   *  submission's mobile_user_id OR ccr_email. */
  mobileUser?: { id: string; email: string };
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidStatementMonth(month: string): boolean {
  return MONTH_RE.test(month);
}

/** True for a real calendar date in YYYY-MM-DD (rejects 2026-02-30 etc.). */
export function isValidStatementDate(date: string): boolean {
  if (!DATE_RE.test(date)) return false;
  const [y, mo, d] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(y, mo - 1, d));
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === mo - 1 &&
    parsed.getUTCDate() === d
  );
}

interface DateRange {
  from: string;
  to: string;
}

/** Last calendar day of a "YYYY-MM" month. */
function monthLastDay(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, '0')}`;
}

/** The filter's inclusive day range, or null for "all time". Throws on bad input. */
function resolveRange(filter: JobStatementFilter): DateRange | null {
  if (filter.month) {
    if (!isValidStatementMonth(filter.month)) {
      throw new Error(`Invalid statement month: ${filter.month}`);
    }
    return { from: `${filter.month}-01`, to: monthLastDay(filter.month) };
  }
  if (!filter.from && !filter.to) return null;
  const { from, to } = filter;
  if (!from || !to || !isValidStatementDate(from) || !isValidStatementDate(to)) {
    throw new Error(`Invalid statement date range: ${from} → ${to}`);
  }
  if (from > to) {
    throw new Error(`Statement date range is reversed: ${from} → ${to}`);
  }
  return { from, to };
}

type Executor = { input: (name: string, type: unknown, value: unknown) => unknown };

/** Shared WHERE fragments: period on `dateExpr`, claimant scope on `alias`. */
function scopeWhere(
  req: Executor,
  filter: JobStatementFilter,
  range: DateRange | null,
  alias: string,
  dateExpr: string,
): string[] {
  const where: string[] = [];
  if (range) {
    req.input('from', sql.VarChar(10), range.from);
    req.input('to', sql.VarChar(10), range.to);
    where.push(`${dateExpr} >= @from`, `${dateExpr} <= @to`);
  }
  if (filter.ccrEmail) {
    req.input('ccrEmail', sql.VarChar(255), filter.ccrEmail);
    where.push(`${alias}.ccr_email = @ccrEmail`);
  }
  if (filter.mobileUser) {
    req.input('mobileUserId', sql.NVarChar(100), filter.mobileUser.id);
    req.input('mobileEmail', sql.VarChar(255), filter.mobileUser.email);
    where.push(`(${alias}.mobile_user_id = @mobileUserId OR ${alias}.ccr_email = @mobileEmail)`);
  }
  return where;
}

const whereClause = (where: string[]): string => (where.length ? `WHERE ${where.join(' AND ')}` : '');

const isoOrNull = (v: unknown): string | null =>
  v instanceof Date ? v.toISOString() : ((v as string | null) ?? null);

type Pool = Awaited<ReturnType<typeof getReadPool>>;

/**
 * Detailing claims. The work date is the latest original visit submission:
 * a job planned for Monday but completed on Wednesday belongs to Wednesday.
 * detail_date is the planner date copied into the mobile form and can be stale
 * on a delayed visit; amendment rows are ignored so a later correction does
 * not move the completed job to the amendment day.
 */
async function loadRunnerRows(
  pool: Pool,
  filter: JobStatementFilter,
  range: DateRange | null,
): Promise<JobStatementRow[]> {
  const req = pool.request();
  const where = scopeWhere(req as unknown as Executor, filter, range, 's', 'wd.work_date');
  const result = await req.query(`
    SELECT TOP 500
      s.id, s.job_id, s.submitted_at, s.approval_status,
      s.num_details, s.major_claim_tier, s.major_claim_amount,
      s.trip_allowance_total, s.veh_expense_amount, s.rpl_expense_amount,
      s.ccr_email,
      j.vehicle_number, j.company, j.detail_id,
      CONVERT(varchar(10), j.job_date, 23) AS job_date,
      CONVERT(varchar(10), wd.work_date, 23) AS work_date,
      COALESCE(NULLIF(LTRIM(RTRIM(wu.full_name)), ''), mu.full_name) AS ccr_name
    FROM fc_runner_submissions s
    LEFT JOIN fc_detailing_jobs j ON j.id = s.job_id
    LEFT JOIN mobile_users mu ON mu.id = s.mobile_user_id
    OUTER APPLY (SELECT TOP 1 u.full_name FROM users u WHERE LOWER(u.email) = LOWER(mu.email)) wu
    OUTER APPLY (
      SELECT MAX(CAST(dr.submitted_at AS DATE)) AS completed_date
      FROM detailing_reports dr
      WHERE dr.detailing_job_id = s.job_id AND dr.mobile_user_id = s.mobile_user_id
        AND dr.supersedes_report_id IS NULL
    ) rep
    CROSS APPLY (
      SELECT COALESCE(rep.completed_date, CAST(s.submitted_at AS DATE), j.job_date) AS work_date
    ) wd
    ${whereClause(where)}
    ORDER BY wd.work_date DESC, s.id DESC
  `);
  return result.recordset.map((r: Record<string, unknown>) => ({
    source: 'detailing' as const,
    submissionId: Number(r.id),
    jobId: String(r.job_id),
    detailId: (r.detail_id as string | null) ?? null,
    vehicleNumber: (r.vehicle_number as string | null) ?? null,
    company: (r.company as string | null) ?? null,
    jobDate: (r.job_date as string | null) ?? null,
    workDate: (r.work_date as string | null) ?? (r.job_date as string | null) ?? null,
    submittedAt: isoOrNull(r.submitted_at),
    numDetails: r.num_details == null ? null : Number(r.num_details),
    majorClaimTier: (r.major_claim_tier as string | null) ?? null,
    majorClaimAmount: Number(r.major_claim_amount ?? 0),
    tripAllowanceTotal: Number(r.trip_allowance_total ?? 0),
    vehExpenseAmount: Number(r.veh_expense_amount ?? 0),
    rplExpenseAmount: Number(r.rpl_expense_amount ?? 0),
    approvalStatus: String(r.approval_status ?? 'PENDING'),
    ccrEmail: (r.ccr_email as string | null) ?? null,
    ccrName: (r.ccr_name as string | null) ?? null,
  }));
}

/** Breakdown day key — identical to the timesheet's (activation date, else submit day). */
const BREAKDOWN_DAY = 'COALESCE(b.activation_date, CAST(b.submitted_at AS DATE))';

/**
 * SRT recovery/breakdown claims (fc_breakdown_submissions) ride the same
 * statement so every mobile-keyed incentive reflects here — they carry no
 * dollar columns of their own (the money rides the paired Recovery Form
 * claim), so they contribute rows/counts, not amounts. Same period as the
 * detailing rows: before 2026-10-13 a month view skipped this filter and
 * listed every breakdown claim ever filed.
 */
async function loadBreakdownRows(
  pool: Pool,
  filter: JobStatementFilter,
  range: DateRange | null,
): Promise<JobStatementRow[]> {
  const req = pool.request();
  const where = scopeWhere(req as unknown as Executor, filter, range, 'b', BREAKDOWN_DAY);
  const result = await req.query(`
    SELECT TOP 200
      b.id, b.breakdown_id, b.vehicle_number, b.company, b.approval_status,
      b.ccr_email, b.submitted_at, b.job_type,
      CONVERT(varchar(10), ${BREAKDOWN_DAY}, 23) AS job_date,
      COALESCE(NULLIF(LTRIM(RTRIM(wu.full_name)), ''), mu.full_name) AS ccr_name
    FROM fc_breakdown_submissions b
    LEFT JOIN mobile_users mu ON mu.id = b.mobile_user_id
    OUTER APPLY (SELECT TOP 1 u.full_name FROM users u WHERE LOWER(u.email) = LOWER(mu.email)) wu
    ${whereClause(where)}
    ORDER BY ${BREAKDOWN_DAY} DESC, b.id DESC
  `);
  return (result.recordset as Record<string, unknown>[]).map((r) => ({
    source: 'breakdown' as const,
    submissionId: Number(r.id),
    jobId: String(r.breakdown_id ?? ''),
    detailId: null,
    vehicleNumber: (r.vehicle_number as string | null) ?? null,
    company: (r.company as string | null) ?? null,
    jobDate: (r.job_date as string | null) ?? null,
    workDate: (r.job_date as string | null) ?? null,
    submittedAt: isoOrNull(r.submitted_at),
    numDetails: null,
    majorClaimTier: `SRT ${String(r.job_type ?? 'RECOVERY')}`,
    majorClaimAmount: 0,
    tripAllowanceTotal: 0,
    vehExpenseAmount: 0,
    rplExpenseAmount: 0,
    approvalStatus: String(r.approval_status ?? 'PENDING'),
    ccrEmail: (r.ccr_email as string | null) ?? null,
    ccrName: (r.ccr_name as string | null) ?? null,
  }));
}

const round2 = (n: number) => Number(n.toFixed(2));

function totalsOf(rows: JobStatementRow[]): JobStatementTotals {
  const counted = rows.filter((r) => r.approvalStatus !== 'REJECTED');
  return {
    jobs: counted.length,
    tripAllowance: round2(counted.reduce((sum, r) => sum + r.tripAllowanceTotal, 0)),
    majorClaims: round2(counted.reduce((sum, r) => sum + r.majorClaimAmount, 0)),
    expenses: round2(
      counted.reduce((sum, r) => sum + r.vehExpenseAmount + r.rplExpenseAmount, 0),
    ),
  };
}

const sortKey = (r: JobStatementRow): string => r.workDate ?? r.submittedAt ?? '';

export async function getJobStatement(filter: JobStatementFilter): Promise<JobStatement> {
  const range = resolveRange(filter);
  const pool = await getReadPool();
  const runnerRows = await loadRunnerRows(pool, filter, range);

  let breakdownRows: JobStatementRow[] = [];
  try {
    breakdownRows = await loadBreakdownRows(pool, filter, range);
  } catch (brkErr) {
    console.error('[jobStatement] breakdown submissions merge failed:', brkErr);
  }

  // Newest work first; ties keep each source's own order (stable sort).
  const rows = [...runnerRows, ...breakdownRows].sort((a, b) =>
    sortKey(b).localeCompare(sortKey(a)),
  );
  return { rows, totals: totalsOf(rows) };
}
