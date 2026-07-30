import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getClaimById } from '@/server/customerClaims';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'cce',
  'customer_service',
  'finance',
];

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireModuleView(request, 'customer-charges', { legacyRoles: READ_ROLES });
    const { id } = await params;

    const claim = await getClaimById(id);
    if (!claim) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: claim });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-claims GET id]', error);
    return NextResponse.json({ success: false, error: 'Failed to load customer claim' }, { status: 500 });
  }
}
