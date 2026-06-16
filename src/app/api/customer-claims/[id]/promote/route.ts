import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { promoteClaimToCharge } from '@/server/customerClaims';
import type { Role } from '@/types/auth';

const CRUD_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'cce',
  'customer_service',
  'finance',
];

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireRole(request, CRUD_ROLES);
    const { id } = await params;

    try {
      const { chargeId } = await promoteClaimToCharge(id, user.userId);
      return NextResponse.json({ success: true, data: { chargeId } });
    } catch (serviceError) {
      console.error('[customer-claims promote]', serviceError);
      return NextResponse.json(
        { success: false, error: 'Claim cannot be promoted to a charge' },
        { status: 409 },
      );
    }
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-claims promote]', error);
    return NextResponse.json({ success: false, error: 'Failed to promote customer claim' }, { status: 500 });
  }
}
