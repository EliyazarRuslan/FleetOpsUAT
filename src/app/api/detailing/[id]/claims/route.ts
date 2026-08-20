import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';

/* ----------------------------------------------------------------------------
 * GET /api/detailing/[id]/claims
 *
 * Every claim/allowance submission filed against a detailing job — the
 * fc_runner_submissions rows the mobile Claim / Allowance section (and the
 * legacy runner token form) writes. Read-only: the Command Center's expanded
 * job card shows these so Finance can see the claimed amounts without leaving
 * the planner. Approval itself stays in Incentives → Runner Claims.
 * -------------------------------------------------------------------------- */

type SubmissionRow = {
  id: number;
  ccr_email: string | null;
  runner_name: string | null;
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
};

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
      .query<SubmissionRow>(`
        SELECT
          s.id, s.ccr_email, s.num_details, s.major_claim_tier,
          s.major_claim_amount, s.trip_allowance_total,
          s.overtime_start, s.overtime_end, s.overtime_hours, s.overtime_reason,
          s.approval_status, s.rejection_reason, s.submitted_at, s.source,
          mu.full_name AS runner_name,
          approver.full_name AS approver_name
        FROM fc_runner_submissions s
        LEFT JOIN mobile_users mu ON mu.id = s.mobile_user_id
        LEFT JOIN users approver ON approver.id = s.approved_by
        WHERE s.job_id = @job_id
        ORDER BY s.submitted_at DESC
      `);

    const data = result.recordset.map((r) => ({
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
    }));

    return NextResponse.json({ success: true, data });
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
