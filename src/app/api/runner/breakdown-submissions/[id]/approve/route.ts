import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

const APPROVER_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(request);
    if (!user)
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    if (!APPROVER_ROLES.includes(user.role)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Only branch manager / finance / super admin can approve',
        },
        { status: 403 },
      );
    }

    const { id } = await params;
    const sid = parseInt(id);
    if (!Number.isFinite(sid) || sid <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    }

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, sid)
      .input('uid', sql.Int, user.userId)
      .query(`
        UPDATE fc_breakdown_submissions
        SET approval_status = 'APPROVED',
            approved_by = @uid,
            approved_at = SYSUTCDATETIME(),
            rejection_reason = NULL
        WHERE id = @id AND approval_status = 'PENDING'
      `);

    if (result.rowsAffected[0] === 0) {
      return NextResponse.json(
        { success: false, error: 'Claim not found or not PENDING' },
        { status: 409 },
      );
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Approve failed' },
      { status: 500 },
    );
  }
}
