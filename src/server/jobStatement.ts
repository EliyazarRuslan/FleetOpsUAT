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
  submissionId: number;
  jobId: string;
  detailId: string | null;
  vehicleNumber: string | null;
  company: string | null;
  jobDate: string | null;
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
  /** Statement month "YYYY-MM" (SG job date, falls back to submit date). */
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

export async function getJobStatement(filter: JobStatementFilter): Promise<JobStatement> {
  const pool = await getReadPool();
  const req = pool.request();

  const where: string[] = [];
  if (filter.month) {
    if (!isValidStatementMonth(filter.month)) {
      throw new Error(`Invalid statement month: ${filter.month}`);
    }
    req.input('month', sql.VarChar(7), filter.month);
    where.push("FORMAT(COALESCE(j.job_date, s.submitted_at), 'yyyy-MM') = @month");
  } else if (filter.from || filter.to) {
    const { from, to } = filter;
    if (!from || !to || !isValidStatementDate(from) || !isValidStatementDate(to)) {
      throw new Error(`Invalid statement date range: ${from} → ${to}`);
    }
    if (from > to) {
      throw new Error(`Statement date range is reversed: ${from} → ${to}`);
    }
    req.input('from', sql.VarChar(10), from);
    req.input('to', sql.VarChar(10), to);
    where.push(
      'CONVERT(varchar(10), COALESCE(j.job_date, s.submitted_at), 23) >= @from',
      'CONVERT(varchar(10), COALESCE(j.job_date, s.submitted_at), 23) <= @to',
    );
  }
  if (filter.ccrEmail) {
    req.input('ccrEmail', sql.VarChar(255), filter.ccrEmail);
    where.push('s.ccr_email = @ccrEmail');
  }
  if (filter.mobileUser) {
    req.input('mobileUserId', sql.NVarChar(100), filter.mobileUser.id);
    req.input('mobileEmail', sql.VarChar(255), filter.mobileUser.email);
    where.push('(s.mobile_user_id = @mobileUserId OR s.ccr_email = @mobileEmail)');
  }

  const result = await req.query(`
    SELECT TOP 500
      s.id, s.job_id, s.submitted_at, s.approval_status,
      s.num_details, s.major_claim_tier, s.major_claim_amount,
      s.trip_allowance_total, s.veh_expense_amount, s.rpl_expense_amount,
      s.ccr_email,
      j.vehicle_number, j.company, j.detail_id,
      CONVERT(varchar(10), j.job_date, 23) AS job_date,
      COALESCE(NULLIF(LTRIM(RTRIM(wu.full_name)), ''), mu.full_name) AS ccr_name
    FROM fc_runner_submissions s
    LEFT JOIN fc_detailing_jobs j ON j.id = s.job_id
    LEFT JOIN mobile_users mu ON mu.id = s.mobile_user_id
    OUTER APPLY (SELECT TOP 1 u.full_name FROM users u WHERE LOWER(u.email) = LOWER(mu.email)) wu
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY COALESCE(j.job_date, s.submitted_at) DESC, s.id DESC
  `);

  const rows: JobStatementRow[] = result.recordset.map((r: Record<string, unknown>) => ({
    submissionId: Number(r.id),
    jobId: String(r.job_id),
    detailId: (r.detail_id as string | null) ?? null,
    vehicleNumber: (r.vehicle_number as string | null) ?? null,
    company: (r.company as string | null) ?? null,
    jobDate: (r.job_date as string | null) ?? null,
    submittedAt:
      r.submitted_at instanceof Date
        ? r.submitted_at.toISOString()
        : ((r.submitted_at as string | null) ?? null),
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

  // SRT recovery/breakdown claims (fc_breakdown_submissions) ride the same
  // statement so every mobile-keyed incentive reflects here — they carry no
  // dollar columns of their own (the money rides the paired Recovery Form
  // claim above), so they contribute rows/counts, not amounts.
  try {
    const brkReq = pool.request();
    const brkWhere: string[] = [];
    if (filter.from && filter.to) {
      brkReq.input('bfrom', sql.VarChar(10), filter.from);
      brkReq.input('bto', sql.VarChar(10), filter.to);
      brkWhere.push(
        "CONVERT(varchar(10), COALESCE(b.activation_date, b.submitted_at), 23) >= @bfrom",
        "CONVERT(varchar(10), COALESCE(b.activation_date, b.submitted_at), 23) <= @bto",
      );
    }
    if (filter.ccrEmail) {
      brkReq.input('bccrEmail', sql.VarChar(255), filter.ccrEmail);
      brkWhere.push('b.ccr_email = @bccrEmail');
    }
    if (filter.mobileUser) {
      brkReq.input('bMobileUserId', sql.NVarChar(100), filter.mobileUser.id);
      brkReq.input('bMobileEmail', sql.VarChar(255), filter.mobileUser.email);
      brkWhere.push('(b.mobile_user_id = @bMobileUserId OR b.ccr_email = @bMobileEmail)');
    }
    const brkResult = await brkReq.query(`
      SELECT TOP 200
        b.id, b.breakdown_id, b.vehicle_number, b.company, b.approval_status,
        b.ccr_email, b.submitted_at, b.job_type,
        CONVERT(varchar(10), COALESCE(b.activation_date, b.submitted_at), 23) AS job_date,
        COALESCE(NULLIF(LTRIM(RTRIM(wu.full_name)), ''), mu.full_name) AS ccr_name
      FROM fc_breakdown_submissions b
      LEFT JOIN mobile_users mu ON mu.id = b.mobile_user_id
      OUTER APPLY (SELECT TOP 1 u.full_name FROM users u WHERE LOWER(u.email) = LOWER(mu.email)) wu
      ${brkWhere.length ? `WHERE ${brkWhere.join(' AND ')}` : ''}
      ORDER BY b.submitted_at DESC
    `);
    for (const r of brkResult.recordset as Record<string, unknown>[]) {
      rows.push({
        submissionId: Number(r.id),
        jobId: String(r.breakdown_id ?? ''),
        detailId: null,
        vehicleNumber: (r.vehicle_number as string | null) ?? null,
        company: (r.company as string | null) ?? null,
        jobDate: (r.job_date as string | null) ?? null,
        submittedAt:
          r.submitted_at instanceof Date
            ? r.submitted_at.toISOString()
            : ((r.submitted_at as string | null) ?? null),
        numDetails: null,
        majorClaimTier: `SRT ${String(r.job_type ?? 'RECOVERY')}`,
        majorClaimAmount: 0,
        tripAllowanceTotal: 0,
        vehExpenseAmount: 0,
        rplExpenseAmount: 0,
        approvalStatus: String(r.approval_status ?? 'PENDING'),
        ccrEmail: (r.ccr_email as string | null) ?? null,
        ccrName: (r.ccr_name as string | null) ?? null,
      });
    }
    rows.sort((a, b) => String(b.jobDate ?? b.submittedAt ?? '').localeCompare(String(a.jobDate ?? a.submittedAt ?? '')));
  } catch (brkErr) {
    console.error('[jobStatement] breakdown submissions merge failed:', brkErr);
  }

  const counted = rows.filter((r) => r.approvalStatus !== 'REJECTED');
  const round2 = (n: number) => Number(n.toFixed(2));
  const totals: JobStatementTotals = {
    jobs: counted.length,
    tripAllowance: round2(counted.reduce((sum, r) => sum + r.tripAllowanceTotal, 0)),
    majorClaims: round2(counted.reduce((sum, r) => sum + r.majorClaimAmount, 0)),
    expenses: round2(
      counted.reduce((sum, r) => sum + r.vehExpenseAmount + r.rplExpenseAmount, 0),
    ),
  };

  return { rows, totals };
}
