import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { db } from '@/server/db';
import { getQuotationById, canDecideQuotation } from '@/server/workshopQuotations';

const LEGACY_DECIDER_ROLES = ['super_admin', 'branch_manager', 'cce', 'customer_service'];

/** POST /api/workshop/quotations/[qid]/approve — approve a pending quotation. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ qid: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { qid } = await params;
    const quotationId = parseInt(qid, 10);
    if (isNaN(quotationId)) {
      return NextResponse.json({ success: false, error: 'Invalid quotation ID' }, { status: 400 });
    }

    const existing = await getQuotationById(quotationId);
    if (!existing) return NextResponse.json({ success: false, error: 'Quotation not found' }, { status: 404 });

    // Assigned approver / approver-pool rule; legacy role check when no pool configured.
    const roles = user.roles ?? [user.role];
    const decision = await canDecideQuotation(user.userId, roles, existing.assignedApprover);
    const allowed = decision === 'LEGACY' ? roles.some((r) => LEGACY_DECIDER_ROLES.includes(r)) : decision;
    if (!allowed) {
      return NextResponse.json(
        { success: false, error: 'This quotation is assigned to another approver' },
        { status: 403 },
      );
    }

    if (existing.status !== 'PENDING') {
      return NextResponse.json(
        { success: false, error: `Quotation is already ${existing.status.toLowerCase()}` },
        { status: 409 },
      );
    }

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, quotationId)
      .input('approvedBy', sql.Int, user.userId)
      .query(`
        UPDATE quotations
        SET status = 'APPROVED', approved_by = @approvedBy, approved_at = SYSDATETIME(),
            rejection_reason = NULL, updated_at = SYSDATETIME()
        WHERE id = @id AND status = 'PENDING'
      `);
    if (result.rowsAffected[0] === 0) {
      return NextResponse.json({ success: false, error: 'Quotation is no longer pending' }, { status: 409 });
    }

    // Sync the parent workshop job's quotation fields.
    // NOTE: the quotation row is already APPROVED at this point — if this sync fails we
    // return 500 with partial state, and a retry will 409, so the job must be re-synced
    // manually. Acceptable tradeoff for now.
    if (existing.workshopJobId) {
      await db.workshopJob.update({
        where: { id: existing.workshopJobId },
        data: { quotationStatus: 'APPROVED', quotationAmount: existing.totalAmount },
      });
    }

    const data = await getQuotationById(quotationId);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('Failed to approve quotation:', error);
    return NextResponse.json({ success: false, error: 'Failed to approve quotation' }, { status: 500 });
  }
}
