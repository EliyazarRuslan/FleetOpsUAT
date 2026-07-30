import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { rejectIncentive } from '@/server/incentives';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const MUTATE_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

const bodySchema = z.object({
  reason: z.string().max(500).optional(),
});

/**
 * POST /api/incentive-ledger/[id]/reject — → REJECTED (reason stored in notes).
 * `id` is the fc_incentives NVARCHAR PK ('inc_...').
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'incentives', 'ledger-reject', { legacyRoles: MUTATE_ROLES });
    const { id } = await params;

    let reason: string | undefined;
    const text = await request.text();
    if (text) {
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
      }
      const parsed = bodySchema.safeParse(json);
      if (!parsed.success) {
        return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
      }
      reason = parsed.data.reason;
    }

    await rejectIncentive(id, user.userId, reason);

    logActionAudit(user, {
      action: 'UPDATE', module: 'incentives', recordTable: 'fc_incentives', recordId: id,
      summary: `Rejected incentive ${id}${reason ? ` — ${reason}` : ''}`,
    }).catch((e) => console.error('[incentive-ledger reject] audit failed:', e));

    return NextResponse.json({ success: true, data: { id, status: 'REJECTED' } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to reject incentive' }, { status: 500 });
  }
}
