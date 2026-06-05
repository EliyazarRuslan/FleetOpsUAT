import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import crypto from 'node:crypto';
import { getPool, getReadPool, sql } from '@/lib/db';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import type { Role } from '@/types/auth';

const CCE_ROLES: Role[] = ['cce', 'customer_service', 'super_admin', 'branch_manager'];
const ELEVATED_ROLES: Role[] = ['super_admin', 'branch_manager'];
const REASON_VALUES = ['RETURN_VEHICLE', 'CLAIM_BILL', 'VOUCHER_SEND', 'QUOTE_CHASE', 'GENERAL'] as const;

function cuid(): string {
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(8).toString('hex');
  return `c${ts}${rand}`;
}

const createSchema = z.object({
  jobId: z.string().max(100).optional(),
  breakdownId: z.string().max(100).optional(),
  customerCode: z.string().max(50).optional(),
  reason: z.enum(REASON_VALUES),
  dueAt: z.string().datetime(),
  notes: z.string().max(1000).optional(),
  cceUserId: z.number().int().positive().optional(),
}).refine(
  (v) => Boolean(v.jobId || v.breakdownId || v.customerCode),
  { message: 'At least one of jobId, breakdownId, or customerCode is required' },
);

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!CCE_ROLES.includes(user.role)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const cceParam = searchParams.get('cce');
    const status = searchParams.get('status') ?? 'OPEN';
    const reason = searchParams.get('reason');
    const dueBefore = searchParams.get('dueBefore');
    const dueAfter = searchParams.get('dueAfter');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') || '50', 10) || 50));

    // Resolve cce filter: 'me' → current user; numeric → that id; null → all
    let cceUserIdFilter: number | null = null;
    if (cceParam === 'me') {
      cceUserIdFilter = user.userId;
    } else if (cceParam !== null && cceParam !== '') {
      const n = parseInt(cceParam, 10);
      if (Number.isFinite(n)) cceUserIdFilter = n;
    }

    // Restriction: plain CCE role may only see their own (regardless of filter)
    if (user.role === 'cce' || user.role === 'customer_service') {
      cceUserIdFilter = user.userId;
    }

    const conditions: string[] = ['1 = 1'];
    if (cceUserIdFilter !== null) conditions.push('f.cce_user_id = @cceUserId');
    if (status) conditions.push('f.status = @status');
    if (reason) conditions.push('f.reason = @reason');
    if (dueBefore) conditions.push('f.due_at < @dueBefore');
    if (dueAfter) conditions.push('f.due_at > @dueAfter');
    const where = conditions.join(' AND ');

    const pool = await getReadPool();

    const countReq = pool.request();
    if (cceUserIdFilter !== null) countReq.input('cceUserId', sql.Int, cceUserIdFilter);
    if (status) countReq.input('status', sql.NVarChar(32), status);
    if (reason) countReq.input('reason', sql.NVarChar(64), reason);
    if (dueBefore) countReq.input('dueBefore', sql.DateTime2, dueBefore);
    if (dueAfter) countReq.input('dueAfter', sql.DateTime2, dueAfter);
    const countResult = await countReq.query(`SELECT COUNT(*) AS total FROM fc_cce_followups f WHERE ${where}`);
    const total = countResult.recordset[0]?.total ?? 0;

    const dataReq = pool.request();
    if (cceUserIdFilter !== null) dataReq.input('cceUserId', sql.Int, cceUserIdFilter);
    if (status) dataReq.input('status', sql.NVarChar(32), status);
    if (reason) dataReq.input('reason', sql.NVarChar(64), reason);
    if (dueBefore) dataReq.input('dueBefore', sql.DateTime2, dueBefore);
    if (dueAfter) dataReq.input('dueAfter', sql.DateTime2, dueAfter);
    dataReq.input('offset', sql.Int, (page - 1) * limit);
    dataReq.input('limit', sql.Int, limit);

    const result = await dataReq.query(`
      SELECT f.*, u.full_name AS cce_full_name
      FROM fc_cce_followups f
      LEFT JOIN users u ON u.id = f.cce_user_id
      WHERE ${where}
      ORDER BY f.due_at ASC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    return NextResponse.json({
      success: true,
      data: result.recordset,
      meta: { total, page, limit },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('GET /api/cce-followups error:', error);
    return NextResponse.json({ success: false, error: 'Failed to load follow-ups' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!CCE_ROLES.includes(user.role)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const data = parsed.data;
    const ownerId = (ELEVATED_ROLES.includes(user.role) && data.cceUserId)
      ? data.cceUserId
      : user.userId;

    const pool = await getPool();
    const id = cuid();

    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('cce_user_id', sql.Int, ownerId)
      .input('job_id', sql.NVarChar(100), data.jobId ?? null)
      .input('breakdown_id', sql.NVarChar(100), data.breakdownId ?? null)
      .input('customer_code', sql.NVarChar(50), data.customerCode ?? null)
      .input('reason', sql.NVarChar(64), data.reason)
      .input('due_at', sql.DateTime2, data.dueAt)
      .input('notes', sql.NVarChar(1000), data.notes ?? null)
      .query(`
        INSERT INTO fc_cce_followups (
          id, cce_user_id, job_id, breakdown_id, customer_code, reason,
          due_at, status, notes, created_at, updated_at
        )
        OUTPUT INSERTED.*
        VALUES (
          @id, @cce_user_id, @job_id, @breakdown_id, @customer_code, @reason,
          @due_at, 'OPEN', @notes, GETDATE(), GETDATE()
        )
      `);

    return NextResponse.json({ success: true, data: result.recordset[0] }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('POST /api/cce-followups error:', error);
    return NextResponse.json({ success: false, error: 'Failed to create follow-up' }, { status: 500 });
  }
}
