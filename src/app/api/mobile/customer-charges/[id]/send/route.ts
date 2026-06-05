import { NextRequest, NextResponse } from 'next/server';
import { getPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * POST /api/mobile/customer-charges/[id]/send
 *
 * DRAFT → SENT. Requires amount > 0 and a non-empty customer_code.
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

    const existing = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT status, amount, customer_code
        FROM fc_customer_charges
        WHERE id = @id
      `);

    if (existing.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Not found' },
        { status: 404 },
      );
    }

    const row = existing.recordset[0] as {
      status: string;
      amount: string | number | null;
      customer_code: string | null;
    };
    if (row.status !== 'DRAFT') {
      return NextResponse.json(
        { success: false, error: `Cannot send a charge in status ${row.status}` },
        { status: 400 },
      );
    }
    if (!(Number(row.amount) > 0)) {
      return NextResponse.json(
        { success: false, error: 'Amount must be greater than 0' },
        { status: 400 },
      );
    }
    if (!row.customer_code || String(row.customer_code).trim() === '') {
      return NextResponse.json(
        { success: false, error: 'customer_code is required before sending' },
        { status: 400 },
      );
    }

    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        UPDATE fc_customer_charges
        SET status = 'SENT', sent_at = GETDATE(), updated_at = GETDATE()
        WHERE id = @id
      `);

    return NextResponse.json({
      success: true,
      data: { id, status: 'SENT' },
    });
  } catch (error) {
    console.error('[mobile/customer-charges/send]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to send customer charge' },
      { status: 500 },
    );
  }
}
