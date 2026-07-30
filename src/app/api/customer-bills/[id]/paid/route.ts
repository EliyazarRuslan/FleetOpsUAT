import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';
import { getBillById, markBillPaid } from '@/server/customerBills';

/**
 * Marking a bill PAID is a finance sign-off action, so it is restricted to
 * finance-capable roles (narrower than the broader list/create/get/submit
 * roles).
 */
const FINANCE_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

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
    m.includes('cannot be')
  );
}

/** POST /api/customer-bills/[id]/paid — BILLED → PAID, return the bill. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'customer-bills', 'mark-paid', { legacyRoles: FINANCE_ROLES });

    const { id } = await params;
    const billId = parseInt(id, 10);
    if (Number.isNaN(billId)) {
      return NextResponse.json({ success: false, error: 'Invalid bill ID' }, { status: 400 });
    }

    try {
      await markBillPaid(billId, user.userId);
    } catch (serviceError) {
      if (isStateGuardError(serviceError)) {
        return NextResponse.json(
          { success: false, error: 'Bill cannot be marked paid (not found or not in BILLED state)' },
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
      action: 'UPDATE', module: 'customer-bills', recordTable: 'fc_customer_bills', recordId: String(billId),
      summary: `Marked bill ${bill.billRef} PAID — SGD ${bill.totalAmount.toFixed(2)}`,
    }).catch((e) => console.error('[customer-bills/:id/paid POST] audit failed:', e));

    return NextResponse.json({ success: true, data: bill });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-bills/:id/paid POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to mark customer bill paid' }, { status: 500 });
  }
}
