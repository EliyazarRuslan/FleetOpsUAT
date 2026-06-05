import { NextRequest, NextResponse } from 'next/server';
import { getPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * POST /api/mobile/vouchers/[id]/redeem
 *
 * Transition ISSUED|SENT → REDEEMED. 400 if voucher is already REDEEMED/VOID.
 */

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

    const { id } = await params;
    const pool = await getPool();

    const lookup = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT id, status FROM fc_vouchers WHERE id = @id');

    if (lookup.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Voucher not found' },
        { status: 404 },
      );
    }

    const voucher = lookup.recordset[0] as { id: string; status: string };
    if (voucher.status === 'REDEEMED' || voucher.status === 'VOID') {
      return NextResponse.json(
        { success: false, error: `Cannot redeem voucher in ${voucher.status} state` },
        { status: 400 },
      );
    }

    const result = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        UPDATE fc_vouchers
        SET status = 'REDEEMED', redeemed_at = GETDATE(), updated_at = GETDATE()
        OUTPUT INSERTED.id, INSERTED.status, INSERTED.redeemed_at
        WHERE id = @id AND status IN ('ISSUED', 'SENT')
      `);

    if (result.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Voucher state changed; refresh and retry' },
        { status: 409 },
      );
    }

    const row = result.recordset[0];
    return NextResponse.json({
      success: true,
      data: {
        id: row.id,
        status: row.status,
        redeemedAt: row.redeemed_at ? new Date(row.redeemed_at).toISOString() : null,
      },
    });
  } catch (error) {
    console.error('[mobile/vouchers/redeem]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to redeem voucher' },
      { status: 500 },
    );
  }
}
