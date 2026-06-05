import { NextRequest, NextResponse } from 'next/server';
import { getPool, sql } from '@/lib/db';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import type { Role } from '@/types/auth';

const CCE_ROLES: Role[] = ['cce', 'customer_service', 'super_admin', 'branch_manager'];
const ELEVATED_ROLES: Role[] = ['super_admin', 'branch_manager'];

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!CCE_ROLES.includes(user.role)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { id } = await params;
    const pool = await getPool();

    const lookup = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT id, cce_user_id, status FROM fc_cce_followups WHERE id = @id');

    if (lookup.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Follow-up not found' }, { status: 404 });
    }

    const current = lookup.recordset[0] as { id: string; cce_user_id: number; status: string };
    const isOwner = current.cce_user_id === user.userId;
    if (!isOwner && !ELEVATED_ROLES.includes(user.role)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    if (current.status !== 'OPEN') {
      return NextResponse.json(
        { success: false, error: `Cannot mark done — follow-up is ${current.status}` },
        { status: 400 },
      );
    }

    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        UPDATE fc_cce_followups
        SET status = 'DONE', closed_at = GETDATE(), updated_at = GETDATE()
        OUTPUT INSERTED.*
        WHERE id = @id AND status = 'OPEN'
      `);

    if (result.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Follow-up state changed before update; refresh and retry' },
        { status: 409 },
      );
    }

    return NextResponse.json({ success: true, data: result.recordset[0] });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('POST /api/cce-followups/[id]/done error:', error);
    return NextResponse.json({ success: false, error: 'Failed to complete follow-up' }, { status: 500 });
  }
}
