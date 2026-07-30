import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const CRUD_ROLES: Role[] = [
  'cce',
  'customer_service',
  'finance',
  'super_admin',
  'branch_manager',
];

const bodySchema = z.object({
  paidAt: z.iso.datetime().optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'customer-charges', 'mark-paid', { legacyRoles: CRUD_ROLES });
    const { id } = await params;

    let paidAt: Date | null = null;
    const text = await request.text();
    if (text) {
      try {
        const parsed = bodySchema.safeParse(JSON.parse(text));
        if (!parsed.success) {
          return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
        }
        if (parsed.data.paidAt) paidAt = new Date(parsed.data.paidAt);
      } catch {
        return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
      }
    }

    const pool = await getPool();
    const existing = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT status, amount, customer_code FROM fc_customer_charges WHERE id = @id');

    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    const existingRow = existing.recordset[0];
    if (existingRow.status !== 'SENT') {
      return NextResponse.json(
        { success: false, error: `Only SENT charges can be marked PAID (current: ${existing.recordset[0].status})` },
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

    logActionAudit(user, {
      action: 'UPDATE', module: 'customer-charges', recordTable: 'fc_customer_charges', recordId: id,
      fieldName: 'status', oldValue: existingRow.status, newValue: 'PAID',
      summary: `Marked charge ${id} PAID for ${existingRow.customer_code} — SGD ${Number(existingRow.amount).toFixed(2)}`,
    }).catch((e) => console.error('[customer-charges paid] audit failed:', e));

    return NextResponse.json({ success: true, data: { id, status: 'PAID' } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-charges paid]', error);
    return NextResponse.json({ success: false, error: 'Failed to mark customer charge paid' }, { status: 500 });
  }
}
