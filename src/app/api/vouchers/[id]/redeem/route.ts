import { NextRequest, NextResponse } from 'next/server';
import { getPool, sql } from '@/lib/db';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const RECOVERY_ROLES: Role[] = ['recovery_team', 'super_admin', 'branch_manager'];
const EXCHANGE_ROLES: Role[] = ['cce', 'customer_service', 'super_admin', 'branch_manager'];

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { id } = await params;
    const pool = await getPool();

    const lookup = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT id, type, status FROM fc_vouchers WHERE id = @id');

    if (lookup.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Voucher not found' }, { status: 404 });
    }

    const voucher = lookup.recordset[0] as { id: string; type: string; status: string };

    // Checked after the lookup: the legacy allowlist depends on voucher type.
    await requireModuleAction(request, 'vouchers', 'redeem', {
      legacyRoles: voucher.type === 'RECOVERY' ? RECOVERY_ROLES : EXCHANGE_ROLES,
    });

    if (voucher.status === 'REDEEMED' || voucher.status === 'VOID') {
      return NextResponse.json(
        { success: false, error: `Cannot redeem voucher in ${voucher.status} state` },
        { status: 400 },
      );
    }

    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        UPDATE fc_vouchers
        SET status = 'REDEEMED', redeemed_at = GETDATE(), updated_at = GETDATE()
        OUTPUT INSERTED.*
        WHERE id = @id AND status IN ('ISSUED', 'SENT')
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
      fieldName: 'status', oldValue: voucher.status, newValue: 'REDEEMED',
      summary: `Redeemed voucher ${updated.voucher_ref} for ${updated.customer_name ?? updated.customer_code ?? 'customer'}${updated.amount != null ? ` — SGD ${Number(updated.amount).toFixed(2)}` : ''}`,
    }).catch((e) => console.error('[vouchers redeem] audit failed:', e));

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('POST /api/vouchers/[id]/redeem error:', error);
    return NextResponse.json({ success: false, error: 'Failed to redeem voucher' }, { status: 500 });
  }
}
