import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool } from '@/lib/db';
import { CHARGE_WAIVABLE, readChargeStatus, waiveChargeRow } from '@/server/customerChargeStatus';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const WAIVE_ROLES: Role[] = ['finance', 'super_admin', 'branch_manager'];

const bodySchema = z.object({
  reason: z.string().min(1).max(500),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'customer-charges', 'waive', { legacyRoles: WAIVE_ROLES });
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
    if (!CHARGE_WAIVABLE.includes(row.status)) {
      return NextResponse.json(
        { success: false, error: `Cannot waive a charge in status ${row.status}` },
        { status: 400 },
      );
    }

    await waiveChargeRow(pool, id, row, reason, user.userId);

    logActionAudit(user, {
      action: 'UPDATE', module: 'customer-charges', recordTable: 'fc_customer_charges', recordId: id,
      fieldName: 'status', oldValue: row.status, newValue: 'WAIVED',
      summary: `Waived charge ${id} for ${row.customerCode} — SGD ${row.amount.toFixed(2)} (${reason})`,
    }).catch((e) => console.error('[customer-charges waive] audit failed:', e));

    return NextResponse.json({ success: true, data: { id, status: 'WAIVED' } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-charges waive]', error);
    return NextResponse.json({ success: false, error: 'Failed to waive customer charge' }, { status: 500 });
  }
}
