import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { approveIncentive } from '@/server/incentives';
import { logActionAudit } from '@/server/audit';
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
    const user = await requireModuleAction(request, 'incentives', 'ledger-approve', { legacyRoles: MUTATE_ROLES });
    const { id } = await params;

    await approveIncentive(id, user.userId);

    logActionAudit(user, {
      action: 'UPDATE', module: 'incentives', recordTable: 'fc_incentives', recordId: id,
      summary: `Approved incentive ${id}`,
    }).catch((e) => console.error('[incentive-ledger approve] audit failed:', e));

    return NextResponse.json({ success: true, data: { id, status: 'APPROVED' } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to approve incentive' }, { status: 500 });
  }
}
