import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

const ALLOWED_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'customer_service',
  'rental_officer',
  'traffic_controller',
  'cce',
  'finance',
];

type Row = {
  id: number;
  job_id: string;
  submitted_at: Date | string;
  approval_status: string;
  trip_allowance_total: number | null;
  num_details: number | null;
  major_claim_tier: string | null;
  ccr_email: string | null;
  token: string | null;
  source: string | null;
  mobile_user_name: string | null;
  vehicle_number: string | null;
  company: string | null;
  job_date: string | null;
  detail_id: string | null;
  job_pic: string | null;
  runner_name: string | null;
  photo_count: number;
  veh_expense_amount: number | null;
  rpl_expense_amount: number | null;
  amendment_count: number | null;
};

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!ALLOWED_ROLES.includes(user.role)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const amendedOnly = searchParams.get('amended') === '1';
    const page = Math.max(1, parseInt(searchParams.get('page') ?? '1'));
    const pageSize = 50;
    const offset = (page - 1) * pageSize;

    const pool = await getPool();
    const req = pool.request();
    req.input('offset', sql.Int, offset);
    req.input('pageSize', sql.Int, pageSize);

    const where: string[] = [];
    if (status) {
      req.input('status', sql.VarChar(20), status);
      where.push('s.approval_status = @status');
    }
    // Claims whose figures were amended after filing (projectRunnerClaim).
    if (amendedOnly) where.push('s.amendment_count > 0');
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const listQuery = `
      SELECT s.id, s.job_id, s.submitted_at, s.approval_status,
             s.trip_allowance_total, s.num_details, s.major_claim_tier,
             s.ccr_email, s.token, s.source,
             s.veh_expense_amount, s.rpl_expense_amount, s.amendment_count,
             j.vehicle_number, j.company, j.job_date, j.detail_id, j.job_pic,
             t.runner_name,
             mu.full_name AS mobile_user_name,
             (SELECT COUNT(*) FROM fc_runner_submission_photos p WHERE p.submission_id = s.id) AS photo_count
      FROM fc_runner_submissions s
      LEFT JOIN fc_detailing_jobs j ON j.id = s.job_id
      LEFT JOIN fc_runner_tokens t ON t.token = s.token
      LEFT JOIN mobile_users mu ON mu.id = s.mobile_user_id
      ${whereSql}
      ORDER BY s.submitted_at DESC
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `;
    const countQuery = `SELECT COUNT(*) AS cnt FROM fc_runner_submissions s ${whereSql}`;

    const [listRes, countRes] = await Promise.all([
      req.query<Row>(listQuery),
      pool.request()
        .input('status', sql.VarChar(20), status ?? null)
        .query<{ cnt: number }>(countQuery),
    ]);

    const total = countRes.recordset[0]?.cnt ?? 0;
    const rows = listRes.recordset.map((r) => ({
      id: r.id,
      jobId: r.job_id,
      submittedAt: r.submitted_at instanceof Date ? r.submitted_at.toISOString() : r.submitted_at,
      approvalStatus: r.approval_status,
      tripAllowanceTotal: r.trip_allowance_total != null ? Number(r.trip_allowance_total) : null,
      numDetails: r.num_details,
      majorClaimTier: r.major_claim_tier,
      ccrEmail: r.ccr_email,
      token: r.token,
      source: r.source ?? 'LINK',
      vehicleNumber: r.vehicle_number,
      company: r.company,
      jobDate: r.job_date,
      detailId: r.detail_id,
      jobPic: r.job_pic,
      runnerName: r.runner_name ?? r.mobile_user_name,
      photoCount: r.photo_count,
      vehExpenseAmount: r.veh_expense_amount != null ? Number(r.veh_expense_amount) : null,
      rplExpenseAmount: r.rpl_expense_amount != null ? Number(r.rpl_expense_amount) : null,
      amendmentCount: r.amendment_count ?? 0,
    }));

    return NextResponse.json({
      success: true,
      data: rows,
      pagination: { page, total, pages: Math.ceil(total / pageSize) },
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to list claims' },
      { status: 500 },
    );
  }
}
