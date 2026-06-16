import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { approveIncentive } from '@/server/incentives';
import type { Role } from '@/types/auth';

const MUTATE_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

/**
 * POST /api/incentive-ledger/[id]/approve — PENDING → APPROVED.
 * `id` is the fc_incentives NVARCHAR PK ('inc_...').
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireRole(request, MUTATE_ROLES);
    const { id } = await params;

    await approveIncentive(id, user.userId);
    return NextResponse.json({ success: true, data: { id, status: 'APPROVED' } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to approve incentive' }, { status: 500 });
  }
}
