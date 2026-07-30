import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';
import { getBillById, markBillBilled } from '@/server/customerBills';

/**
 * Marking a bill BILLED materialises its lines into customer charges — a
 * finance sign-off action, so it is restricted to finance-capable roles
 * (narrower than the broader list/create/get/submit roles).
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

/**
 * POST /api/customer-bills/[id]/billed — APPROVED → BILLED (materialises lines
 * into customer charges), return the refreshed bill.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'customer-bills', 'mark-billed', { legacyRoles: FINANCE_ROLES });

    const { id } = await params;
    const billId = parseInt(id, 10);
    if (Number.isNaN(billId)) {
      return NextResponse.json({ success: false, error: 'Invalid bill ID' }, { status: 400 });
    }

    let billingResult: { promoted: string[]; failed: string[] };
    try {
      billingResult = await markBillBilled(billId, user.userId);
    } catch (serviceError) {
      if (isStateGuardError(serviceError)) {
        return NextResponse.json(
          { success: false, error: 'Bill cannot be billed (not found or not in APPROVED state)' },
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
      summary: `Marked bill ${bill.billRef} BILLED — SGD ${bill.totalAmount.toFixed(2)}`,
    }).catch((e) => console.error('[customer-bills/:id/billed POST] audit failed:', e));

    // The bill is BILLED, but one or more claim promotions failed post-commit.
    // Surface them as a non-fatal warning so the caller can retry /promote per
    // failed claim (promoteClaimToCharge is idempotent).
    if (billingResult.failed.length > 0) {
      return NextResponse.json({
        success: true,
        data: bill,
        warning: `Bill marked BILLED but ${billingResult.failed.length} claim(s) failed to promote to charges and need a manual retry.`,
        failedClaimIds: billingResult.failed,
      });
    }

    return NextResponse.json({ success: true, data: bill });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-bills/:id/billed POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to mark customer bill billed' }, { status: 500 });
  }
}
