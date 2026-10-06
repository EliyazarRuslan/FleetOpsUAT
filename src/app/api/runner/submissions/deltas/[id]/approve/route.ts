import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const APPROVER_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

/** Approve the PENDING top-up an amendment created on an already-APPROVED claim. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireModuleAction(request, 'incentives', 'ccr-approve', { legacyRoles: APPROVER_ROLES });
    const { id } = await params;
    const did = parseInt(id, 10);
    if (!Number.isFinite(did) || did <= 0) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const pool = await getPool();
    const result = await pool.request().input('id', sql.Int, did).input('uid', sql.Int, user.userId).query(`
      UPDATE fc_runner_submission_deltas
      SET approval_status = 'APPROVED', approved_by = @uid, approved_at = GETDATE(), rejection_reason = NULL
      WHERE id = @id AND approval_status = 'PENDING'
    `);
    if (result.rowsAffected[0] === 0) return NextResponse.json({ success: false, error: 'Delta not found or not PENDING' }, { status: 409 });

    logActionAudit(user, { action: 'UPDATE', module: 'incentives', recordTable: 'fc_runner_submission_deltas', recordId: String(did), summary: `Approved claim delta ${did}` })
      .catch((e) => console.error('[delta approve] audit failed:', e));
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    console.error('[delta approve] failed:', err);
    return NextResponse.json({ success: false, error: 'Approve failed' }, { status: 500 });
  }
}
