import { NextRequest, NextResponse } from 'next/server';
import { getPlatformPool, sql } from '@/lib/platformdb';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { logAudit } from '@/lib/audit';
import type { Role } from '@/types/auth';

const APPROVER_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance', 'cce'];

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const numId = parseInt(id, 10);
    if (isNaN(numId) || numId <= 0) {
      return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
    }
    const body = await req.json();

    const action = body.action as string;
    if (!['approve', 'reject'].includes(action)) {
      return NextResponse.json({ error: 'Invalid action. Must be "approve" or "reject".' }, { status: 400 });
    }

    // One endpoint serves both decisions, so the gate keys off the parsed action.
    const currentUser = await requireModuleAction(req, 'quotations', action, { legacyRoles: APPROVER_ROLES });

    const pool = await getPlatformPool();

    // Verify quotation exists and is in a valid state
    const existing = await pool.request()
      .input('id', sql.Int, numId)
      .query('SELECT id, status, quotation_ref FROM quotations WHERE id = @id');

    if (existing.recordset.length === 0) {
      return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
    }

    const quotation = existing.recordset[0];
    if (!['draft', 'sent'].includes(quotation.status)) {
      return NextResponse.json(
        { error: `Cannot ${action} a quotation with status "${quotation.status}"` },
        { status: 400 }
      );
    }

    const newStatus = action === 'approve' ? 'approved' : 'rejected';

    const updateReq = pool.request()
      .input('id', sql.Int, numId)
      .input('status', sql.VarChar(20), newStatus)
      .input('approved_by', sql.Int, currentUser.userId);

    let updateQuery = `
      UPDATE quotations
      SET status = @status,
          approved_by = @approved_by,
          approved_at = GETDATE(),
          updated_at = GETDATE()
    `;

    if (action === 'reject' && body.reason) {
      updateReq.input('rejection_reason', sql.NVarChar(sql.MAX), body.reason);
      updateQuery += ', rejection_reason = @rejection_reason';
    }

    updateQuery += ' WHERE id = @id';
    await updateReq.query(updateQuery);

    await logAudit({
      userId: currentUser.userId,
      action: `quotation_${action}`,
      entityType: 'quotation',
      entityId: numId,
      oldValues: { status: quotation.status },
      newValues: { status: newStatus, reason: body.reason || null },
    });

    return NextResponse.json({
      message: `Quotation ${quotation.quotation_ref} ${newStatus}`,
    });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Quotation approve/reject error:', error);
    return NextResponse.json({ error: 'Failed to process quotation action' }, { status: 500 });
  }
}
