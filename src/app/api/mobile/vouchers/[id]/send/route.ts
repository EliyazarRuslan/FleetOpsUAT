import { NextRequest, NextResponse } from 'next/server';
import { getPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * POST /api/mobile/vouchers/[id]/send
 *
 * Transition ISSUED → SENT. Sets sent_at = now. 400 if current state is not
 * ISSUED.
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
    if (voucher.status !== 'ISSUED') {
      return NextResponse.json(
        { success: false, error: 'Voucher must be ISSUED to send' },
        { status: 400 },
      );
    }

    const result = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        UPDATE fc_vouchers
        SET status = 'SENT', sent_at = GETDATE(), updated_at = GETDATE()
        OUTPUT INSERTED.id, INSERTED.status, INSERTED.sent_at
        WHERE id = @id AND status = 'ISSUED'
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
        sentAt: row.sent_at ? new Date(row.sent_at).toISOString() : null,
      },
    });
  } catch (error) {
    console.error('[mobile/vouchers/send]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to send voucher' },
      { status: 500 },
    );
  }
}
