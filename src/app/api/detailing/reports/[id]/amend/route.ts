import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { amendDetailingReport, AmendError } from '@/server/detailing/amendReport';
import { amendSchema, normaliseTierCsv } from '@/server/detailing/amendSchema';
import type { Role } from '@/types/auth';

const AMEND_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce'];

/** CCE amends a CCR's filed detailing claim from the Command Center with a mandatory reason. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireModuleAction(request, 'incentives', 'ccr-amend', { legacyRoles: AMEND_ROLES });
    const { id } = await params;
    const parsed = amendSchema.omit({ clientReportId: true }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const { numberOfDetail, majorJobClaim, remarks, changeReason } = parsed.data;
    const result = await amendDetailingReport({
      reportId: id,
      actor: { kind: 'WEB', userId: user.userId, email: user.email },
      patch: { numberOfDetail, majorJobClaim: normaliseTierCsv(majorJobClaim), remarks },
      changeReason,
    });
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    if (err instanceof AmendError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    console.error('[detailing amend] failed:', err);
    return NextResponse.json({ success: false, error: 'Amendment failed' }, { status: 500 });
  }
}
