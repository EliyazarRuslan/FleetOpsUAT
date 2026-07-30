import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';
import { getBillById, addLinesFromClaims } from '@/server/customerBills';

const BILL_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'cce',
  'customer_service',
  'finance',
];

/** A wrong-status service error maps to 409; anything else is a 500. */
function isStateGuardError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const m = error.message;
  return (
    m.includes('DRAFT') ||
    m.includes('SUBMITTED') ||
    m.includes('APPROVED') ||
    m.includes('BILLED') ||
    m.includes('state') ||
    m.includes('not APPROVED') ||
    m.includes('cannot be')
  );
}

const bodySchema = z.object({
  claimIds: z.array(z.string().min(1)).min(1),
});

/**
 * POST /api/customer-bills/[id]/lines — append CLAIM lines to a DRAFT bill from
 * a set of APPROVED claims, then return the refreshed bill.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'customer-bills', 'add-lines', { legacyRoles: BILL_ROLES });

    const { id } = await params;
    const billId = parseInt(id, 10);
    if (Number.isNaN(billId)) {
      return NextResponse.json({ success: false, error: 'Invalid bill ID' }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
    }

    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }

    try {
      await addLinesFromClaims(billId, parsed.data.claimIds, user.userId);
    } catch (serviceError) {
      if (isStateGuardError(serviceError)) {
        return NextResponse.json(
          { success: false, error: 'Lines can only be added to a DRAFT bill with APPROVED claims' },
          { status: 409 },
        );
      }
      throw serviceError;
    }

    const bill = await getBillById(billId);
    if (!bill) {
      return NextResponse.json({ success: false, error: 'Bill not found' }, { status: 404 });
    }

    logActionAudit(user, {
      action: 'CREATE', module: 'customer-bills', recordTable: 'fc_customer_bill_lines', recordId: String(billId),
      summary: `Added ${parsed.data.claimIds.length} claim line(s) to bill ${bill.billRef} — new total SGD ${bill.totalAmount.toFixed(2)}`,
    }).catch((e) => console.error('[customer-bills/:id/lines POST] audit failed:', e));

    return NextResponse.json({ success: true, data: bill });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-bills/:id/lines POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to add bill lines' }, { status: 500 });
  }
}
