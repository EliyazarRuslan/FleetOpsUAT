import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const APPROVER_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];
const bodySchema = z.object({ reason: z.string().trim().min(1).max(500) });

/** Reject the PENDING top-up an amendment created on an already-APPROVED claim. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireModuleAction(request, 'incentives', 'ccr-reject', { legacyRoles: APPROVER_ROLES });
    const { id } = await params;
    const did = parseInt(id, 10);
    if (!Number.isFinite(did) || did <= 0) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: 'A rejection reason is required' }, { status: 400 });
    const { reason } = parsed.data;

    const pool = await getPool();
    const result = await pool.request()
      .input('id', sql.Int, did).input('uid', sql.Int, user.userId).input('reason', sql.NVarChar(500), reason)
      .query(`
        UPDATE fc_runner_submission_deltas
        SET approval_status = 'REJECTED', approved_by = @uid, approved_at = GETDATE(), rejection_reason = @reason
        WHERE id = @id AND approval_status = 'PENDING'
      `);
    if (result.rowsAffected[0] === 0) return NextResponse.json({ success: false, error: 'Delta not found or not PENDING' }, { status: 409 });

    logActionAudit(user, { action: 'UPDATE', module: 'incentives', recordTable: 'fc_runner_submission_deltas', recordId: String(did), summary: `Rejected claim delta ${did}: ${reason}` })
      .catch((e) => console.error('[delta reject] audit failed:', e));
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    console.error('[delta reject] failed:', err);
    return NextResponse.json({ success: false, error: 'Reject failed' }, { status: 500 });
  }
}
