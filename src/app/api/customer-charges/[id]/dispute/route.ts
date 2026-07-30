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
  reason: z.string().min(1).max(500),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'customer-charges', 'dispute', { legacyRoles: CRUD_ROLES });
    const { id } = await params;

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const { reason } = parsed.data;

    const pool = await getPool();
    const existing = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT status, description, amount, customer_code FROM fc_customer_charges WHERE id = @id');

    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    const row = existing.recordset[0];
    if (row.status !== 'SENT') {
      return NextResponse.json(
        { success: false, error: `Only SENT charges can be disputed (current: ${row.status})` },
        { status: 400 },
      );
    }

    const disputeNote = `Dispute: ${reason}`;
    const newDescription = row.description
      ? `${row.description}\n${disputeNote}`
      : disputeNote;
    const truncated = newDescription.length > 1000 ? newDescription.slice(0, 1000) : newDescription;

    await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('description', sql.NVarChar(1000), truncated)
      .query(`
        UPDATE fc_customer_charges
        SET status = 'DISPUTED',
            description = @description,
            updated_at = GETDATE()
        WHERE id = @id
      `);

    logActionAudit(user, {
      action: 'UPDATE', module: 'customer-charges', recordTable: 'fc_customer_charges', recordId: id,
      fieldName: 'status', oldValue: row.status, newValue: 'DISPUTED',
      summary: `Disputed charge ${id} for ${row.customer_code} — SGD ${Number(row.amount).toFixed(2)} (${reason})`,
    }).catch((e) => console.error('[customer-charges dispute] audit failed:', e));

    return NextResponse.json({ success: true, data: { id, status: 'DISPUTED' } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-charges dispute]', error);
    return NextResponse.json({ success: false, error: 'Failed to dispute customer charge' }, { status: 500 });
  }
}
