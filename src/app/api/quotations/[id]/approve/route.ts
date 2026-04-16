import { NextRequest, NextResponse } from 'next/server';
import { getPlatformPool, sql } from '@/lib/platformdb';
import { getUserFromRequest } from '@/lib/auth';
import { logAudit } from '@/lib/audit';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const currentUser = await getUserFromRequest(req);
    if (!currentUser) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }
    if (!['super_admin', 'branch_manager', 'finance', 'cce'].includes(currentUser.role)) {
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 });
    }

    const { id } = await params;
    const numId = parseInt(id, 10);
    if (isNaN(numId) || numId <= 0) {
      return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
    }
    const pool = await getPlatformPool();
    const body = await req.json();

    const action = body.action as string;
    if (!['approve', 'reject'].includes(action)) {
      return NextResponse.json({ error: 'Invalid action. Must be "approve" or "reject".' }, { status: 400 });
    }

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
    console.error('Quotation approve/reject error:', error);
    return NextResponse.json({ error: 'Failed to process quotation action' }, { status: 500 });
  }
}
