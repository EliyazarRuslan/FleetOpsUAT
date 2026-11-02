import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool } from '@/lib/db';
import { CHARGE_DISPUTABLE, disputeChargeRow, readChargeStatus } from '@/server/customerChargeStatus';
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
    const row = await readChargeStatus(pool, id);
    if (!row) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    if (!CHARGE_DISPUTABLE.includes(row.status)) {
      return NextResponse.json(
        { success: false, error: `Only SENT charges can be disputed (current: ${row.status})` },
        { status: 400 },
      );
    }

    await disputeChargeRow(pool, id, row, reason);

    logActionAudit(user, {
      action: 'UPDATE', module: 'customer-charges', recordTable: 'fc_customer_charges', recordId: id,
      fieldName: 'status', oldValue: row.status, newValue: 'DISPUTED',
      summary: `Disputed charge ${id} for ${row.customerCode} — SGD ${row.amount.toFixed(2)} (${reason})`,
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
