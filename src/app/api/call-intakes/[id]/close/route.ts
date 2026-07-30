import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';

const CCE_SIDE_ROLES = ['cce', 'customer_service', 'super_admin', 'branch_manager'] as const;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'call-intakes', 'close', { legacyRoles: [...CCE_SIDE_ROLES] });
    const { id } = await params;

    const pool = await getPool();
    const existingRes = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`SELECT id, status FROM fc_call_intakes WHERE id = @id`);
    const existing = existingRes.recordset[0];
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Call intake not found' }, { status: 404 });
    }
    if (existing.status === 'CLOSED') {
      return NextResponse.json({ success: false, error: 'Call intake is already CLOSED' }, { status: 400 });
    }

    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        UPDATE fc_call_intakes
        SET status = 'CLOSED', closed_at = GETDATE(), updated_at = GETDATE()
        OUTPUT INSERTED.*
        WHERE id = @id
      `);

    logActionAudit(user, {
      action: 'UPDATE', module: 'call-intakes', recordTable: 'fc_call_intakes', recordId: id,
      fieldName: 'status', oldValue: existing.status, newValue: 'CLOSED',
      summary: 'Closed call intake',
    }).catch((e) => console.error('[call-intakes close] audit failed:', e));

    return NextResponse.json({ success: true, data: result.recordset[0] });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[call-intakes] close error', error);
    return NextResponse.json({ success: false, error: 'Failed to close call intake' }, { status: 500 });
  }
}
