import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import type { Role } from '@/types/auth';
import { getBillById, submitBill } from '@/server/customerBills';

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
    m.includes('cannot be')
  );
}

/** POST /api/customer-bills/[id]/submit — DRAFT → SUBMITTED, return the bill. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireRole(request, BILL_ROLES);

    const { id } = await params;
    const billId = parseInt(id, 10);
    if (Number.isNaN(billId)) {
      return NextResponse.json({ success: false, error: 'Invalid bill ID' }, { status: 400 });
    }

    try {
      await submitBill(billId, user.userId);
    } catch (serviceError) {
      if (isStateGuardError(serviceError)) {
        return NextResponse.json(
          { success: false, error: 'Bill cannot be submitted (not found or not in DRAFT state)' },
          { status: 409 },
        );
      }
      throw serviceError;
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
    console.error('[customer-bills/:id/submit POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to submit customer bill' }, { status: 500 });
  }
}
