import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleAction } from '@/server/accessControl';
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

/**
 * Map a customerBills state-guard error (wrong source status, e.g. "not in
 * DRAFT state") to a 409 Conflict. Any other failure is treated as a 500.
 */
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

const patchSchema = z.object({
  claimIds: z.array(z.string().min(1)).optional(),
});

/** GET /api/customer-bills/[id] — single bill with lines + workflow status. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireModuleView(request, 'customer-bills', { legacyRoles: BILL_ROLES });

    const { id } = await params;
    const billId = parseInt(id, 10);
    if (Number.isNaN(billId)) {
      return NextResponse.json({ success: false, error: 'Invalid bill ID' }, { status: 400 });
    }

    const bill = await getBillById(billId);
    if (!bill) {
      return NextResponse.json({ success: false, error: 'Bill not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: bill });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-bills/:id GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load customer bill' }, { status: 500 });
  }
}

/**
 * PATCH /api/customer-bills/[id] — edit a DRAFT bill.
 *
 * `customerBills` exposes no notes/header setter, so this forwards any
 * `{ claimIds }` to `addLinesFromClaims` (DRAFT-guarded in the service) and
 * returns the refreshed bill. With no claimIds it is a no-op that returns the
 * current bill.
 */
export async function PATCH(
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

    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }

    if (parsed.data.claimIds && parsed.data.claimIds.length > 0) {
      try {
        await addLinesFromClaims(billId, parsed.data.claimIds, user.userId);
      } catch (serviceError) {
        if (isStateGuardError(serviceError)) {
          return NextResponse.json(
            { success: false, error: 'Bill is not in a state that allows editing' },
            { status: 409 },
          );
        }
        throw serviceError;
      }
    }

    const bill = await getBillById(billId);
    if (!bill) {
      return NextResponse.json({ success: false, error: 'Bill not found' }, { status: 404 });
    }

    if (parsed.data.claimIds && parsed.data.claimIds.length > 0) {
      logActionAudit(user, {
        action: 'UPDATE', module: 'customer-bills', recordTable: 'fc_customer_bill_lines', recordId: String(billId),
        summary: `Added ${parsed.data.claimIds.length} claim line(s) to bill ${bill.billRef} — new total SGD ${bill.totalAmount.toFixed(2)}`,
      }).catch((e) => console.error('[customer-bills/:id PATCH] audit failed:', e));
    }

    return NextResponse.json({ success: true, data: bill });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-bills/:id PATCH]', error);
    return NextResponse.json({ success: false, error: 'Failed to update customer bill' }, { status: 500 });
  }
}
