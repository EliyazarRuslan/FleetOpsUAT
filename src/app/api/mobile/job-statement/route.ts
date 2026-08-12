import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import {
  getJobStatement,
  isValidStatementDate,
  isValidStatementMonth,
} from '@/server/jobStatement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Longest from→to span served — a week/day view never needs more than this. */
const MAX_RANGE_DAYS = 62;

function rangeDays(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
}

/**
 * GET /api/mobile/job-statement?month=YYYY-MM
 * GET /api/mobile/job-statement?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * The calling CCR/SRT's own Job Statement — their detailing-job claims for
 * the period (trip allowance + major-job claim + declared expenses breakdown),
 * with totals excluding rejected claims. `from`/`to` (inclusive, ≤62 days)
 * serves the week/day views; otherwise month, defaulting to the current month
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
    const from = searchParams.get('from');
    const to = searchParams.get('to');
    const scopedUser = { id: mobileUser.id, email: mobileUser.email };

    if (from !== null || to !== null) {
      if (
        !from ||
        !to ||
        !isValidStatementDate(from) ||
        !isValidStatementDate(to) ||
        from > to ||
        rangeDays(from, to) > MAX_RANGE_DAYS
      ) {
        return NextResponse.json(
          { success: false, error: 'Invalid date range' },
          { status: 400 },
        );
      }
      const statement = await getJobStatement({ from, to, mobileUser: scopedUser });
      return NextResponse.json({ success: true, data: { from, to, ...statement } });
    }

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

    const statement = await getJobStatement({ month, mobileUser: scopedUser });

    return NextResponse.json({ success: true, data: { month, ...statement } });
  } catch (error) {
    console.error('[mobile job-statement] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load job statement' },
      { status: 500 },
    );
  }
}
