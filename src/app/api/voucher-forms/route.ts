import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { listVoucherForms } from '@/server/vehicleVoucherForms/store';

/**
 * GET /api/voucher-forms?jobId= — vouchers filled against a detailing job,
 * for the web Command Center. Session auth, gated on the detailing module.
 *
 * Unlike the mobile list this is job-scoped rather than creator-scoped: CCE
 * needs to see every CCR's voucher on the job they're reviewing.
 */

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    // No legacyRoles: pre-v2 the Command Center board itself was gated only on
    // detailing module visibility, and a voucher is an attachment of a job the
    // caller can already see. v2 policy rows govern from the seed onward.
    await requireModuleView(request, 'detailing');

    const jobId = new URL(request.url).searchParams.get('jobId');
    if (!jobId || jobId.trim() === '') {
      return NextResponse.json({ success: false, error: 'jobId is required' }, { status: 400 });
    }

    const forms = await listVoucherForms({ jobId: jobId.trim() });
    return NextResponse.json({ success: true, data: forms });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[voucher-forms web GET] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load vouchers' },
      { status: 500 },
    );
  }
}
