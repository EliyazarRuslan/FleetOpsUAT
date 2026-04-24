import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

const APPROVER_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

const rejectSchema = z.object({
  reason: z.string().min(1).max(500),
});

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
          error: 'Only branch manager / finance / super admin can reject',
        },
        { status: 403 },
      );
    }

    const { id } = await params;
    const sid = parseInt(id);
    if (!Number.isFinite(sid) || sid <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const parsed = rejectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message ?? 'Invalid request',
        },
        { status: 400 },
      );
    }

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, sid)
      .input('uid', sql.Int, user.userId)
      .input('reason', sql.NVarChar(500), parsed.data.reason)
      .query(`
        UPDATE fc_breakdown_submissions
        SET approval_status = 'REJECTED',
            approved_by = @uid,
            approved_at = SYSUTCDATETIME(),
            rejection_reason = @reason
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
      { success: false, error: err instanceof Error ? err.message : 'Reject failed' },
      { status: 500 },
    );
  }
}
