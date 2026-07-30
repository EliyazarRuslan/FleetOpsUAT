import { NextRequest, NextResponse } from 'next/server';
import { getPlatformPool, sql } from '@/lib/platformdb';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleCreate } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const MUTATE_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

export async function GET(req: NextRequest) {
  try {
    // Login-only pre-v2, so no legacyRoles: legacy mode is unchanged and v2
    // mode requires Incentives view.
    await requireModuleView(req, 'incentives');

    const pool = await getPlatformPool();
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') || '';
    const incentiveType = searchParams.get('incentive_type') || '';
    const userId = searchParams.get('user_id') || '';
    const periodMonth = searchParams.get('period_month') || '';
    const page = parseInt(searchParams.get('page') || '1');
    const limit = Math.min(parseInt(searchParams.get('limit') || '50'), 200);

    let where = '1=1';
    if (status) where += ' AND i.status = @status';
    if (incentiveType) where += ' AND i.incentive_type = @incentiveType';
    if (userId) where += ' AND i.user_id = @userId';
    if (periodMonth) where += ' AND i.period_month = @periodMonth';

    const countReq = pool.request();
    if (status) countReq.input('status', sql.VarChar, status);
    if (incentiveType) countReq.input('incentiveType', sql.VarChar, incentiveType);
    if (userId) countReq.input('userId', sql.Int, parseInt(userId));
    if (periodMonth) countReq.input('periodMonth', sql.VarChar, periodMonth);
    const countResult = await countReq.query(
      `SELECT COUNT(*) as total FROM incentives i WHERE ${where}`
    );
    const total = countResult.recordset[0].total;

    const dataReq = pool.request();
    if (status) dataReq.input('status', sql.VarChar, status);
    if (incentiveType) dataReq.input('incentiveType', sql.VarChar, incentiveType);
    if (userId) dataReq.input('userId', sql.Int, parseInt(userId));
    if (periodMonth) dataReq.input('periodMonth', sql.VarChar, periodMonth);
    const offset = (page - 1) * limit;
    dataReq.input('offset', sql.Int, offset);
    dataReq.input('limit', sql.Int, limit);

    const result = await dataReq.query(`
      SELECT i.id, i.user_id, i.user_name, i.incentive_type, i.wo_num,
             i.recovery_id, i.amount, i.description, i.status, i.approved_by,
             i.approved_at, i.paid_at, i.period_month, i.notes, i.created_by,
             i.created_at
      FROM incentives i
      WHERE ${where}
      ORDER BY i.created_at DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    return NextResponse.json({
      incentives: result.recordset,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Incentives GET error:', error);
    return NextResponse.json({ error: 'Failed to fetch incentives' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const currentUser = await requireModuleCreate(req, 'incentives', { legacyRoles: MUTATE_ROLES });

    const pool = await getPlatformPool();
    const body = await req.json();

    const result = await pool.request()
      .input('user_id', sql.Int, body.user_id)
      .input('user_name', sql.VarChar(200), body.user_name)
      .input('incentive_type', sql.VarChar(20), body.incentive_type || 'other')
      .input('wo_num', sql.VarChar(50), body.wo_num || null)
      .input('recovery_id', sql.Int, body.recovery_id || null)
      .input('amount', sql.Decimal(18, 2), body.amount)
      .input('description', sql.NVarChar(500), body.description || null)
      .input('status', sql.VarChar(20), 'pending_cce')
      .input('period_month', sql.VarChar(7), body.period_month || null)
      .input('notes', sql.NVarChar(sql.MAX), body.notes || null)
      .input('created_by', sql.Int, currentUser.userId)
      .query(`
        INSERT INTO incentives (user_id, user_name, incentive_type, wo_num, recovery_id, amount, description, status, period_month, notes, created_by, created_at, updated_at)
        OUTPUT INSERTED.id
        VALUES (@user_id, @user_name, @incentive_type, @wo_num, @recovery_id, @amount, @description, @status, @period_month, @notes, @created_by, GETDATE(), GETDATE())
      `);

    logActionAudit(currentUser, {
      action: 'CREATE', module: 'incentives', recordTable: 'incentives', recordId: String(result.recordset[0].id),
      summary: `Created incentive for ${body.user_name || 'user'} (${body.incentive_type || 'other'}) — SGD ${Number(body.amount).toFixed(2)}`,
    }).catch((e) => console.error('[incentives POST] audit failed:', e));

    return NextResponse.json(
      { id: result.recordset[0].id, message: 'Incentive created' },
      { status: 201 }
    );
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Incentives POST error:', error);
    return NextResponse.json({ error: 'Failed to create incentive' }, { status: 500 });
  }
}
