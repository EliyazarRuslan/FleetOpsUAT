import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getJobStatement, isValidStatementMonth } from '@/server/jobStatement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/incentives/job-statement?month=YYYY-MM&ccr=<email>
 *
 * Job Statement for the web Incentives tab — per-CCR allowance statement
 * (trip allowance + major-job claim + declared expenses per detailing job).
 * Optional ccr filter narrows to one claimant; totals exclude rejected rows.
 *
 * Auth: Incentives module view (same gate as the rest of the Incentives page).
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireModuleView(request, 'incentives');

    const { searchParams } = new URL(request.url);
    const month = searchParams.get('month') ?? undefined;
    const ccrEmail = searchParams.get('ccr')?.trim() || undefined;
    if (month !== undefined && !isValidStatementMonth(month)) {
      return NextResponse.json({ success: false, error: 'Invalid month' }, { status: 400 });
    }
    if (ccrEmail !== undefined && ccrEmail.length > 255) {
      return NextResponse.json({ success: false, error: 'Invalid ccr filter' }, { status: 400 });
    }

    const statement = await getJobStatement({ month, ccrEmail });
    return NextResponse.json({ success: true, data: { month: month ?? null, ...statement } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[incentives job-statement] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load job statement' },
      { status: 500 },
    );
  }
}
