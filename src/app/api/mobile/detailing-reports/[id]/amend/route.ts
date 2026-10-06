import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { amendDetailingReport, AmendError } from '@/server/detailing/amendReport';
import { amendSchema, normaliseTierCsv } from '@/server/detailing/amendSchema';

/** CCR amends their own filed detailing claim (No. of detail / tier / remarks) with a mandatory reason. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { id } = await params;
    const parsed = amendSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const { numberOfDetail, majorJobClaim, remarks, changeReason, clientReportId } = parsed.data;

    const result = await amendDetailingReport({
      reportId: id,
      actor: { kind: 'MOBILE', mobileUserId: mobileUser.id, email: mobileUser.email, fullName: mobileUser.fullName ?? null },
      patch: { numberOfDetail, majorJobClaim: normaliseTierCsv(majorJobClaim), remarks },
      changeReason,
      clientReportId,
    });
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    if (err instanceof AmendError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    console.error('[mobile amend] failed:', err);
    return NextResponse.json({ success: false, error: 'Amendment failed' }, { status: 500 });
  }
}
