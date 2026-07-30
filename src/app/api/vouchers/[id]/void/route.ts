import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getPool, sql } from '@/lib/db';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const RECOVERY_ROLES: Role[] = ['recovery_team', 'super_admin', 'branch_manager'];
const EXCHANGE_ROLES: Role[] = ['cce', 'customer_service', 'super_admin', 'branch_manager'];

const voidSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json().catch(() => null);
    const parsed = voidSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { id } = await params;
    const pool = await getPool();

    const lookup = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT id, type, status, notes FROM fc_vouchers WHERE id = @id');

    if (lookup.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Voucher not found' }, { status: 404 });
    }

    const voucher = lookup.recordset[0] as {
      id: string; type: string; status: string; notes: string | null;
    };

    // Checked after the lookup: the legacy allowlist depends on voucher type.
    await requireModuleAction(request, 'vouchers', 'void', {
      legacyRoles: voucher.type === 'RECOVERY' ? RECOVERY_ROLES : EXCHANGE_ROLES,
    });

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

    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('notes', sql.NVarChar(1000), truncated)
      .query(`
        UPDATE fc_vouchers
        SET status = 'VOID', notes = @notes, updated_at = GETDATE()
        OUTPUT INSERTED.*
        WHERE id = @id AND status <> 'REDEEMED' AND status <> 'VOID'
      `);

    if (result.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Voucher state changed before update; refresh and retry' },
        { status: 409 },
      );
    }

    const updated = result.recordset[0];
    logActionAudit(user, {
      action: 'UPDATE', module: 'vouchers', recordTable: 'fc_vouchers', recordId: id,
      fieldName: 'status', oldValue: voucher.status, newValue: 'VOID',
      summary: `Voided voucher ${updated.voucher_ref} (${parsed.data.reason})${updated.amount != null ? ` — SGD ${Number(updated.amount).toFixed(2)}` : ''}`,
    }).catch((e) => console.error('[vouchers void] audit failed:', e));

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('POST /api/vouchers/[id]/void error:', error);
    return NextResponse.json({ success: false, error: 'Failed to void voucher' }, { status: 500 });
  }
}
