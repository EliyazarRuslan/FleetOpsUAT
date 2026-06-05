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
  breakdown_id: string;
  submitted_at: Date | string;
  approval_status: string;
  ccr_email: string | null;
  token: string | null;
  activation_date: Date | string | null;
  activation_time: string | null;
  call_taken_by: string | null;
  job_type: string | null;
  vehicle_number: string | null;
  vehicle_model: string | null;
  company: string | null;
  caller_name: string | null;
  caller_hp: string | null;
  needs_replacement: boolean | number | null;
  location: string | null;
  workshop: string | null;
  towing_vendor: string | null;
  runner_name: string | null;
  source: string | null;
  mobile_user_name: string | null;
  brk_vehicle_number: string | null;
  brk_customer_name: string | null;
  brk_severity: string | null;
  brk_urgency: string | null;
  brk_status: string | null;
};

function toIso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function toDateIso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(request);
    if (!user)
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    if (!ALLOWED_ROLES.includes(user.role)) {
      return NextResponse.json(
        { success: false, error: 'Insufficient permissions' },
        { status: 403 },
      );
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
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
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const listQuery = `
      SELECT s.id, s.breakdown_id, s.submitted_at, s.approval_status,
             s.ccr_email, s.token, s.activation_date, s.activation_time,
             s.call_taken_by, s.job_type,
             s.vehicle_number, s.vehicle_model, s.company,
             s.caller_name, s.caller_hp, s.needs_replacement,
             s.location, s.workshop, s.towing_vendor,
             s.source,
             t.runner_name,
             mu.full_name AS mobile_user_name,
             v.vehicle_number AS brk_vehicle_number,
             v.customer_name AS brk_customer_name,
             b.severity AS brk_severity,
             b.urgency AS brk_urgency,
             b.status AS brk_status
      FROM fc_breakdown_submissions s
      LEFT JOIN fc_runner_tokens t ON t.token = s.token
      LEFT JOIN mobile_users mu ON mu.id = s.mobile_user_id
      LEFT JOIN breakdown_cases b ON b.id = s.breakdown_id
      LEFT JOIN vehicles v ON v.id = b.vehicle_id
      ${whereSql}
      ORDER BY s.submitted_at DESC
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `;
    const countQuery = `SELECT COUNT(*) AS cnt FROM fc_breakdown_submissions s ${whereSql}`;

    const [listRes, countRes] = await Promise.all([
      req.query<Row>(listQuery),
      pool
        .request()
        .input('status', sql.VarChar(20), status ?? null)
        .query<{ cnt: number }>(countQuery),
    ]);

    const total = countRes.recordset[0]?.cnt ?? 0;
    const rows = listRes.recordset.map((r) => ({
      id: r.id,
      breakdownId: r.breakdown_id,
      submittedAt: toIso(r.submitted_at),
      approvalStatus: r.approval_status,
      ccrEmail: r.ccr_email,
      token: r.token,
      activationDate: toDateIso(r.activation_date),
      activationTime: r.activation_time,
      callTakenBy: r.call_taken_by,
      jobType: r.job_type,
      vehicleNumber: r.vehicle_number ?? r.brk_vehicle_number,
      vehicleModel: r.vehicle_model,
      company: r.company ?? r.brk_customer_name,
      callerName: r.caller_name,
      callerHp: r.caller_hp,
      needsReplacement:
        r.needs_replacement == null ? null : Boolean(r.needs_replacement),
      location: r.location,
      workshop: r.workshop,
      towingVendor: r.towing_vendor,
      // Mobile-origin rows have a NULL token + populated mobile_user_id;
      // fall through to the joined mobile_users.full_name so the SRT Claims
      // grid renders the driver name in the Runner column.
      runnerName: r.runner_name ?? r.mobile_user_name,
      source: r.source,
      breakdown: {
        severity: r.brk_severity,
        urgency: r.brk_urgency,
        status: r.brk_status,
      },
    }));

    return NextResponse.json({
      success: true,
      data: rows,
      pagination: { page, total, pages: Math.ceil(total / pageSize) },
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to list breakdown claims',
      },
      { status: 500 },
    );
  }
}
