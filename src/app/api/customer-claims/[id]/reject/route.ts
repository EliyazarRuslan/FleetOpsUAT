import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { rejectClaim, getClaimById } from '@/server/customerClaims';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const CRUD_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'cce',
  'customer_service',
  'finance',
];

const rejectSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'customer-charges', 'claim-reject', { legacyRoles: CRUD_ROLES });
    const { id } = await params;

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = rejectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'A rejection reason is required' }, { status: 400 });
    }

    try {
      await rejectClaim(id, user.userId, parsed.data.reason);
    } catch (serviceError) {
      console.error('[customer-claims reject]', serviceError);
      return NextResponse.json(
        { success: false, error: 'Claim cannot be rejected' },
        { status: 409 },
      );
    }

    const claim = await getClaimById(id);
    if (!claim) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    logActionAudit(user, {
      action: 'UPDATE', module: 'customer-charges', recordTable: 'fc_customer_claims', recordId: id,
      summary: `Rejected claim ${claim.claimRef} (${claim.customerName ?? 'no customer'}) — SGD ${claim.amount.toFixed(2)}: ${parsed.data.reason}`,
    }).catch((e) => console.error('[customer-claims reject POST] audit failed:', e));

    return NextResponse.json({ success: true, data: claim });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-claims reject]', error);
    return NextResponse.json({ success: false, error: 'Failed to reject customer claim' }, { status: 500 });
  }
}
