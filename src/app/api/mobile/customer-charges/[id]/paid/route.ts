import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getPool, sql } from '@/lib/db';
import { AuthError } from '@/lib/auth';
import { requireMobileFinancialAction } from '@/server/mobile/financialAccess';
import { logActionAudit } from '@/server/audit';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * POST /api/mobile/customer-charges/[id]/paid
 *
 * SENT → PAID. Body optionally carries paidAt (ISO 8601); defaults to GETDATE().
 */

const bodySchema = z.object({
  paidAt: z.iso.datetime().optional(),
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

    const actor = await requireMobileFinancialAction(mobileUser, 'customer-charges', 'mark-paid', ['cce', 'customer_service', 'finance', 'super_admin', 'branch_manager']);

    const { id } = await params;

    let paidAt: Date | null = null;
    const text = await request.text();
    if (text) {
      try {
        const parsed = bodySchema.safeParse(JSON.parse(text));
        if (!parsed.success) {
          return NextResponse.json(
            { success: false, error: parsed.error.issues[0].message },
            { status: 400 },
          );
        }
        if (parsed.data.paidAt) paidAt = new Date(parsed.data.paidAt);
      } catch {
        return NextResponse.json(
          { success: false, error: 'Invalid JSON body' },
          { status: 400 },
        );
      }
    }

    const pool = await getPool();
    const existing = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT status FROM fc_customer_charges WHERE id = @id');

    if (existing.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Not found' },
        { status: 404 },
      );
    }
    const currentStatus = existing.recordset[0].status as string;
    if (currentStatus !== 'SENT') {
      return NextResponse.json(
        {
          success: false,
          error: `Only SENT charges can be marked PAID (current: ${currentStatus})`,
        },
        { status: 400 },
      );
    }

    const req = pool.request().input('id', sql.NVarChar(100), id);
    if (paidAt) {
      req.input('paid_at', sql.DateTime2, paidAt);
      await req.query(`
        UPDATE fc_customer_charges
        SET status = 'PAID', paid_at = @paid_at, updated_at = GETDATE()
        WHERE id = @id
      `);
    } else {
      await req.query(`
        UPDATE fc_customer_charges
        SET status = 'PAID', paid_at = GETDATE(), updated_at = GETDATE()
        WHERE id = @id
      `);
    }

    await logActionAudit(actor, { action: 'UPDATE', module: 'customer-charges', recordTable: 'fc_customer_charges', recordId: id, fieldName: 'status', newValue: 'PAID', summary: 'Mobile paid by ' + mobileUser.id });

    return NextResponse.json({
      success: true,
      data: {
        id,
        status: 'PAID',
        paidAt: paidAt ? paidAt.toISOString() : new Date().toISOString(),
      },
    });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    console.error('[mobile/customer-charges/paid]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to mark customer charge paid' },
      { status: 500 },
    );
  }
}
