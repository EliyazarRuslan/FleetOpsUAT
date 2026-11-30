import { NextRequest, NextResponse } from 'next/server';
import type { ConnectionPool } from 'mssql';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';
import type { LineAmendment } from '@/lib/earningsLedger/types';
import type { ClaimDelta, ClaimReport, ClaimSubmission } from '@/lib/claims/claimCardTypes';
import { parseReportExpenses } from '@/lib/claims/reportExpenses';

/* ----------------------------------------------------------------------------
 * GET /api/detailing/[id]/claims
 *
 * Every claim/allowance submission filed against a detailing job — the
 * fc_runner_submissions rows the mobile Claim / Allowance section (and the
 * legacy runner token form) writes — plus, per submission, the effective
 * (unsuperseded) detailing_reports behind it, each report's amendment chain
 * and any top-up deltas raised by post-approval amendments. The Command
 * Center's expanded job card shows these so a CCE can see what was claimed,
 * what changed and why. Approval itself stays in Incentives → Runner Claims.
 * -------------------------------------------------------------------------- */

type SubmissionRow = {
  id: number;
  ccr_email: string | null;
  runner_name: string | null;
  mobile_user_id: string | null;
  num_details: number | null;
  major_claim_tier: string | null;
  major_claim_amount: number | string | null;
  trip_allowance_total: number | string | null;
  overtime_start: string | null;
  overtime_end: string | null;
  overtime_hours: number | string | null;
  overtime_reason: string | null;
  approval_status: string | null;
  approver_name: string | null;
  rejection_reason: string | null;
  submitted_at: Date | string | null;
  source: string | null;
  amendment_count: number | null;
};

type ReportRow = {
  id: string;
  mobile_user_id: string | null;
  visit_seq: number | null;
  number_of_detail: number | null;
  major_job_claim: string | null;
  total_trip_allowance: number | string | null;
  remarks: string | null;
  detail_reason: string | null;
  supersedes_report_id: string | null;
  vehicle_expenses: string | null;
};

type ChainRow = {
  line_id: string;
  id: string;
  prev_id: string | null;
  number_of_detail: number | null;
  amended_by: string | null;
  amended_via: string | null;
  change_reason: string | null;
  submitted_at: Date | string | null;
  depth: number;
};

type DeltaRow = {
  id: number;
  submission_id: number;
  details_delta: number | string | null;
  amount_delta: number | string | null;
  reason: string | null;
  approval_status: string | null;
};

const SUBMISSIONS_SQL = `
  SELECT
    s.id, s.ccr_email, s.mobile_user_id, s.num_details, s.major_claim_tier,
    s.major_claim_amount, s.trip_allowance_total,
    s.overtime_start, s.overtime_end, s.overtime_hours, s.overtime_reason,
    s.approval_status, s.rejection_reason, s.submitted_at, s.source, s.amendment_count,
    mu.full_name AS runner_name,
    approver.full_name AS approver_name
  FROM fc_runner_submissions s
  LEFT JOIN mobile_users mu ON mu.id = s.mobile_user_id
  LEFT JOIN users approver ON approver.id = s.approved_by
  WHERE s.job_id = @job_id
  ORDER BY s.submitted_at DESC
`;

/** Effective reports on the job — filed forms AND Completed-Job auto rows.
 *  Auto rows are the claim of record when the visit locked without Submit Job;
 *  Amend copies them to a real revision (auto_claimed = 0). Failed-visit pay
 *  stays on the timesheet. */
const REPORTS_SQL = `
  SELECT dr.id, dr.mobile_user_id, dr.visit_seq, dr.number_of_detail, dr.major_job_claim,
    dr.total_trip_allowance, dr.remarks, dr.detail_reason, dr.supersedes_report_id, dr.vehicle_expenses
  FROM detailing_reports dr
  WHERE dr.detailing_job_id = @job_id AND dr.failed_at IS NULL
    AND dr.superseded_at IS NULL
  ORDER BY dr.mobile_user_id, dr.visit_seq, dr.submitted_at
`;

/** Amendment chain behind every live amended report on the job (line_id = live row). */
const CHAIN_SQL = `
  ;WITH chain AS (
    SELECT cur.id AS line_id, cur.id, cur.supersedes_report_id, cur.number_of_detail, cur.amended_by,
      cur.amended_via, cur.change_reason, cur.submitted_at, 0 AS depth
    FROM detailing_reports cur
    WHERE cur.detailing_job_id = @job_id AND cur.superseded_at IS NULL AND cur.supersedes_report_id IS NOT NULL
    UNION ALL
    SELECT c.line_id, p.id, p.supersedes_report_id, p.number_of_detail, p.amended_by,
      p.amended_via, p.change_reason, p.submitted_at, c.depth + 1
    FROM chain c JOIN detailing_reports p ON p.id = c.supersedes_report_id
  )
  SELECT line_id, id, supersedes_report_id AS prev_id, number_of_detail, amended_by, amended_via,
    change_reason, submitted_at, depth
  FROM chain ORDER BY line_id, depth
`;

const DELTAS_SQL = `
  SELECT d.id, d.submission_id, d.details_delta, d.amount_delta, d.reason, d.approval_status
  FROM fc_runner_submission_deltas d
  JOIN fc_runner_submissions s ON s.id = d.submission_id
  WHERE s.job_id = @job_id
  ORDER BY d.created_at DESC
`;

function toIso(value: Date | string | null): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function toNum(value: number | string | null): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const viaOf = (v: string | null): LineAmendment['via'] => (v === 'MOBILE' || v === 'WEB' ? v : null);

/** Chain rows (ordered line_id, depth) → one hop per (row, predecessor) pair, newest first. */
function groupAmendments(rows: ChainRow[]): Map<string, LineAmendment[]> {
  const byLine = new Map<string, ChainRow[]>();
  for (const row of rows) {
    const key = String(row.line_id);
    byLine.set(key, [...(byLine.get(key) ?? []), row]);
  }
  const out = new Map<string, LineAmendment[]>();
  for (const [lineId, hops] of byLine) {
    const sorted = [...hops].sort((a, b) => Number(a.depth) - Number(b.depth));
    const amendments = sorted.flatMap((row, i) => {
      const prev = sorted[i + 1];
      if (!prev) return [];
      return [{
        fromDetails: Number(prev.number_of_detail ?? 0),
        toDetails: Number(row.number_of_detail ?? 0),
        by: row.amended_by,
        at: toIso(row.submitted_at) ?? '',
        reason: row.change_reason ?? '',
        via: viaOf(row.amended_via),
      }];
    });
    if (amendments.length) out.set(lineId, amendments);
  }
  return out;
}

function groupReports(rows: ReportRow[], amendments: Map<string, LineAmendment[]>): Map<string, ClaimReport[]> {
  const out = new Map<string, ClaimReport[]>();
  for (const r of rows) {
    const key = r.mobile_user_id ?? '';
    const report: ClaimReport = {
      id: String(r.id),
      visitSeq: r.visit_seq,
      numberOfDetail: Number(r.number_of_detail ?? 0),
      majorJobClaim: r.major_job_claim,
      totalTripAllowance: toNum(r.total_trip_allowance) ?? 0,
      remarks: r.remarks,
      detailReason: r.detail_reason ?? null,
      amendments: amendments.get(String(r.id)) ?? [],
      expenses: parseReportExpenses(r.vehicle_expenses),
    };
    out.set(key, [...(out.get(key) ?? []), report]);
  }
  return out;
}

function groupDeltas(rows: DeltaRow[]): Map<number, ClaimDelta[]> {
  const out = new Map<number, ClaimDelta[]>();
  for (const d of rows) {
    const delta: ClaimDelta = {
      id: d.id,
      detailsDelta: toNum(d.details_delta) ?? 0,
      amountDelta: toNum(d.amount_delta) ?? 0,
      reason: d.reason ?? '',
      approvalStatus: d.approval_status ?? 'PENDING',
    };
    out.set(d.submission_id, [...(out.get(d.submission_id) ?? []), delta]);
  }
  return out;
}

type JobContext = { reports: Map<string, ClaimReport[]>; deltas: Map<number, ClaimDelta[]> };

async function loadJobContext(pool: ConnectionPool, jobId: string): Promise<JobContext> {
  const run = <T>(text: string) =>
    pool.request().input('job_id', sql.NVarChar(100), jobId).query<T>(text);
  const [reports, chain, deltas] = await Promise.all([
    run<ReportRow>(REPORTS_SQL),
    run<ChainRow>(CHAIN_SQL),
    run<DeltaRow>(DELTAS_SQL),
  ]);
  return {
    reports: groupReports(reports.recordset, groupAmendments(chain.recordset)),
    deltas: groupDeltas(deltas.recordset),
  };
}

function toSubmission(r: SubmissionRow, ctx: JobContext): ClaimSubmission {
  return {
    id: r.id,
    submittedBy: r.runner_name?.trim() || r.ccr_email || null,
    numDetails: r.num_details,
    majorClaimTier: r.major_claim_tier,
    majorClaimAmount: toNum(r.major_claim_amount),
    tripAllowanceTotal: toNum(r.trip_allowance_total),
    overtimeStart: r.overtime_start,
    overtimeEnd: r.overtime_end,
    overtimeHours: toNum(r.overtime_hours),
    overtimeReason: r.overtime_reason,
    approvalStatus: r.approval_status,
    approvedByName: r.approver_name,
    rejectionReason: r.rejection_reason,
    submittedAt: toIso(r.submitted_at),
    source: r.source,
    amendmentCount: Number(r.amendment_count ?? 0),
    reports: ctx.reports.get(r.mobile_user_id ?? '') ?? [],
    deltas: ctx.deltas.get(r.id) ?? [],
  };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    await requireModuleView(request, 'detailing');

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });
    }

    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('job_id', sql.NVarChar(100), id)
      .query<SubmissionRow>(SUBMISSIONS_SQL);

    const rows = result.recordset;
    const ctx: JobContext = rows.length
      ? await loadJobContext(pool, id)
      : { reports: new Map(), deltas: new Map() };

    return NextResponse.json({ success: true, data: rows.map((r) => toSubmission(r, ctx)) });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[detailing claims] failed:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load claim submissions' },
      { status: 500 },
    );
  }
}
