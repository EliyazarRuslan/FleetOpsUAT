import { NextRequest, NextResponse } from 'next/server';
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

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'customer-charges', 'send', { legacyRoles: CRUD_ROLES });
    const { id } = await params;

    const pool = await getPool();
    const existing = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT status, amount, customer_code
        FROM fc_customer_charges WHERE id = @id
      `);

    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    const row = existing.recordset[0];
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

    await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        UPDATE fc_customer_charges
        SET status = 'SENT', sent_at = GETDATE(), updated_at = GETDATE()
        WHERE id = @id
      `);

    logActionAudit(user, {
      action: 'UPDATE', module: 'customer-charges', recordTable: 'fc_customer_charges', recordId: id,
      fieldName: 'status', oldValue: row.status, newValue: 'SENT',
      summary: `Sent charge ${id} to ${row.customer_code} — SGD ${Number(row.amount).toFixed(2)}`,
    }).catch((e) => console.error('[customer-charges send] audit failed:', e));

    return NextResponse.json({ success: true, data: { id, status: 'SENT' } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-charges send]', error);
    return NextResponse.json({ success: false, error: 'Failed to send customer charge' }, { status: 500 });
  }
}
