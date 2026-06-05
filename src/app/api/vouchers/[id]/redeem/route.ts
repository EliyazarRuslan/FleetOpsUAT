import { NextRequest, NextResponse } from 'next/server';
import { getPool, sql } from '@/lib/db';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import type { Role } from '@/types/auth';

const RECOVERY_ROLES: Role[] = ['recovery_team', 'super_admin', 'branch_manager'];
const EXCHANGE_ROLES: Role[] = ['cce', 'customer_service', 'super_admin', 'branch_manager'];
const ALWAYS_ALLOWED: Role[] = ['super_admin', 'branch_manager'];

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

    if (!ALWAYS_ALLOWED.includes(user.role)) {
      const allowed = voucher.type === 'RECOVERY' ? RECOVERY_ROLES : EXCHANGE_ROLES;
      if (!allowed.includes(user.role)) {
        return NextResponse.json(
          { success: false, error: `Role ${user.role} cannot redeem ${voucher.type} vouchers` },
          { status: 403 },
        );
      }
    }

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

    return NextResponse.json({ success: true, data: result.recordset[0] });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('POST /api/vouchers/[id]/redeem error:', error);
    return NextResponse.json({ success: false, error: 'Failed to redeem voucher' }, { status: 500 });
  }
}
