import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const APPROVER_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const user = await requireModuleAction(request, 'incentives', 'srt-approve', { legacyRoles: APPROVER_ROLES });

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

    logActionAudit(user, {
      action: 'UPDATE', module: 'incentives', recordTable: 'fc_breakdown_submissions', recordId: String(sid),
      summary: `Approved breakdown submission ${sid}`,
    }).catch((e) => console.error('[breakdown-submissions approve] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Approve failed' },
      { status: 500 },
    );
  }
}
