import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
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
    const user = await requireModuleAction(request, 'incentives', 'srt-reject', { legacyRoles: APPROVER_ROLES });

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

    logActionAudit(user, {
      action: 'UPDATE', module: 'incentives', recordTable: 'fc_breakdown_submissions', recordId: String(sid),
      summary: `Rejected breakdown submission ${sid} — ${parsed.data.reason}`,
    }).catch((e) => console.error('[breakdown-submissions reject] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Reject failed' },
      { status: 500 },
    );
  }
}
