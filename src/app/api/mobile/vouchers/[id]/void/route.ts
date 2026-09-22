import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getPool, sql } from '@/lib/db';
import { AuthError } from '@/lib/auth';
import { requireMobileFinancialAction } from '@/server/mobile/financialAccess';
import { logActionAudit } from '@/server/audit';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * POST /api/mobile/vouchers/[id]/void
 *
 * Set status='VOID'. Prepend "Void: <reason>" to notes (truncate to 1000). 400
 * if voucher is REDEEMED.
 */

const voidSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = voidSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }

    const { id } = await params;
    const pool = await getPool();

    const lookup = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT id, type, status, notes FROM fc_vouchers WHERE id = @id');

    if (lookup.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Voucher not found' },
        { status: 404 },
      );
    }

    const voucher = lookup.recordset[0] as {
      id: string;
      type: string;
      status: string;
      notes: string | null;
    };

    const actor = await requireMobileFinancialAction(mobileUser, 'vouchers', 'void', voucher.type === 'RECOVERY' ? ['recovery_team', 'super_admin', 'branch_manager'] : ['cce', 'customer_service', 'super_admin', 'branch_manager']);

    if (voucher.status === 'REDEEMED') {
      return NextResponse.json(
        { success: false, error: 'Cannot void a redeemed voucher' },
        { status: 400 },
      );
    }
    if (voucher.status === 'VOID') {
      return NextResponse.json(
        { success: false, error: 'Voucher is already void' },
        { status: 400 },
      );
    }

    const newNotes = voucher.notes
      ? `Void: ${parsed.data.reason}\n${voucher.notes}`
      : `Void: ${parsed.data.reason}`;
    const truncated = newNotes.length > 1000 ? newNotes.slice(0, 1000) : newNotes;

    const result = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('notes', sql.NVarChar(1000), truncated)
      .query(`
        UPDATE fc_vouchers
        SET status = 'VOID', notes = @notes, updated_at = GETDATE()
        OUTPUT INSERTED.id, INSERTED.status, INSERTED.notes
        WHERE id = @id AND status <> 'REDEEMED' AND status <> 'VOID'
      `);

    if (result.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Voucher state changed; refresh and retry' },
        { status: 409 },
      );
    }

    const row = result.recordset[0];
    await logActionAudit(actor, { action: 'UPDATE', module: 'vouchers', recordTable: 'fc_vouchers', recordId: id, fieldName: 'status', newValue: 'VOID', summary: 'Mobile void by ' + mobileUser.id });

    return NextResponse.json({
      success: true,
      data: { id: row.id, status: row.status, notes: row.notes ?? null },
    });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    console.error('[mobile/vouchers/void]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to void voucher' },
      { status: 500 },
    );
  }
}
