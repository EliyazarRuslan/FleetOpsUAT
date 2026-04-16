import { NextRequest, NextResponse } from 'next/server';
import { getPlatformPool, sql } from '@/lib/platformdb';
import { getUserFromRequest } from '@/lib/auth';
import { logAudit } from '@/lib/audit';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const currentUser = await getUserFromRequest(req);
    if (!currentUser) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }

    const { id } = await params;
    const numId = parseInt(id, 10);
    if (isNaN(numId) || numId <= 0) {
      return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
    }
    const pool = await getPlatformPool();
    const result = await pool.request()
      .input('id', sql.Int, numId)
      .query('SELECT * FROM incentives WHERE id = @id');

    if (result.recordset.length === 0) {
      return NextResponse.json({ error: 'Incentive not found' }, { status: 404 });
    }
    return NextResponse.json(result.recordset[0]);
  } catch (error: unknown) {
    console.error('Incentive GET error:', error);
    return NextResponse.json({ error: 'Failed to fetch incentive' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const currentUser = await getUserFromRequest(req);
    if (!currentUser) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }

    const { id } = await params;
    const numId = parseInt(id, 10);
    if (isNaN(numId) || numId <= 0) {
      return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
    }
    const pool = await getPlatformPool();
    const body = await req.json();

    // Fetch existing record for audit
    const existing = await pool.request()
      .input('id', sql.Int, numId)
      .query('SELECT * FROM incentives WHERE id = @id');

    if (existing.recordset.length === 0) {
      return NextResponse.json({ error: 'Incentive not found' }, { status: 404 });
    }

    const oldRecord = existing.recordset[0];
    const fields: string[] = [];
    const request = pool.request().input('id', sql.Int, numId);

    if (body.status !== undefined) {
      if (body.status === 'approved' || body.status === 'paid') {
        if (!['super_admin', 'branch_manager', 'finance'].includes(currentUser.role)) {
          return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 });
        }
      }

      fields.push('status = @status');
      request.input('status', sql.VarChar(20), body.status);

      if (body.status === 'approved') {
        fields.push('approved_by = @approved_by');
        fields.push('approved_at = GETDATE()');
        request.input('approved_by', sql.Int, currentUser.userId);
      }
      if (body.status === 'paid') {
        fields.push('paid_at = GETDATE()');
      }
    }
    if (body.amount !== undefined) { fields.push('amount = @amount'); request.input('amount', sql.Decimal(18, 2), body.amount); }
    if (body.description !== undefined) { fields.push('description = @description'); request.input('description', sql.NVarChar(500), body.description); }
    if (body.notes !== undefined) { fields.push('notes = @notes'); request.input('notes', sql.NVarChar(sql.MAX), body.notes); }
    if (body.period_month !== undefined) { fields.push('period_month = @period_month'); request.input('period_month', sql.VarChar(7), body.period_month); }

    if (fields.length === 0) {
      return NextResponse.json({ error: 'No fields to update' }, { status: 400 });
    }

    fields.push('updated_at = GETDATE()');
    await request.query(`UPDATE incentives SET ${fields.join(', ')} WHERE id = @id`);

    if (body.status && body.status !== oldRecord.status) {
      await logAudit({
        userId: currentUser.userId,
        action: `incentive_${body.status}`,
        entityType: 'incentive',
        entityId: numId,
        oldValues: { status: oldRecord.status },
        newValues: { status: body.status },
      });
    }

    return NextResponse.json({ message: 'Incentive updated' });
  } catch (error: unknown) {
    console.error('Incentive PUT error:', error);
    return NextResponse.json({ error: 'Failed to update incentive' }, { status: 500 });
  }
}
