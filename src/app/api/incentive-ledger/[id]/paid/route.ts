import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { markIncentivePaid } from '@/server/incentives';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const MUTATE_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

/**
 * POST /api/incentive-ledger/[id]/paid — APPROVED → PAID.
 * `id` is the fc_incentives NVARCHAR PK ('inc_...').
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'incentives', 'ledger-paid', { legacyRoles: MUTATE_ROLES });
    const { id } = await params;

    await markIncentivePaid(id, user.userId);

    logActionAudit(user, {
      action: 'UPDATE', module: 'incentives', recordTable: 'fc_incentives', recordId: id,
      summary: `Marked incentive ${id} as paid`,
    }).catch((e) => console.error('[incentive-ledger paid] audit failed:', e));

    return NextResponse.json({ success: true, data: { id, status: 'PAID' } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to mark incentive paid' }, { status: 500 });
  }
}
