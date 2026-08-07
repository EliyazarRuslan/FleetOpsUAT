import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getJobStatement, isValidStatementMonth } from '@/server/jobStatement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/mobile/job-statement?month=YYYY-MM
 *
 * The calling CCR/SRT's own Job Statement — their detailing-job claims for
 * the month (trip allowance + major-job claim + declared expenses breakdown),
 * with totals excluding rejected claims. Month defaults to the current month
 * (Asia/Singapore).
 *
 * Auth: mobile bearer JWT; scoped to the caller's own submissions.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const month =
      searchParams.get('month') ??
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Singapore',
        year: 'numeric',
        month: '2-digit',
      })
        .format(new Date())
        .slice(0, 7);
    if (!isValidStatementMonth(month)) {
      return NextResponse.json({ success: false, error: 'Invalid month' }, { status: 400 });
    }

    const statement = await getJobStatement({
      month,
      mobileUser: { id: mobileUser.id, email: mobileUser.email },
    });

    return NextResponse.json({ success: true, data: { month, ...statement } });
  } catch (error) {
    console.error('[mobile job-statement] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load job statement' },
      { status: 500 },
    );
  }
}
