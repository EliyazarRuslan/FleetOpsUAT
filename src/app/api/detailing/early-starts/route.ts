import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { requireModuleView } from '@/server/accessControl';
import { ensureJobActionsTable } from '@/server/detailing/jobActions';
import { ensureEarlyStartTable } from '@/server/claims/earlyStartStore';
import { loadEarlyStarts, type EarlyStartFilter } from '@/server/claims/earlyStartList';
import { EARLY_START_AMOUNT, EARLY_START_CUTOFF } from '@/lib/claims/earlyStart';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseFilter(params: URLSearchParams): EarlyStartFilter | null {
  const jobId = params.get('jobId')?.trim();
  if (jobId) return jobId.length <= 100 ? { jobId } : null;
  const date = params.get('date')?.trim() ?? '';
  return DATE_RE.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ? { date } : null;
}

/**
 * GET /api/detailing/early-starts?date=YYYY-MM-DD | ?jobId=<id>
 *
 * CCR visits started before 08:30 SGT that Traffic may authorize the $25
 * early-start claim for — one SGT Start day (Command Center board) or one job
 * (Claim / Allowance card). Command Center viewers read; deciding is
 * POST ./decision behind detailing::authorize-early-start.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireModuleView(request, 'detailing');
    const filter = parseFilter(new URL(request.url).searchParams);
    if (!filter) {
      return NextResponse.json({ success: false, data: null, error: 'Pass date=YYYY-MM-DD or jobId' }, { status: 400 });
    }
    // Both tables are created lazily; the list joins them.
    await Promise.all([ensureEarlyStartTable(), ensureJobActionsTable()]);
    const pool = await getReadPool();
    const items = await loadEarlyStarts({ request: () => pool.request() }, filter);
    return NextResponse.json({
      success: true,
      data: { cutoff: EARLY_START_CUTOFF, amount: EARLY_START_AMOUNT, items },
      error: null,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, data: null, error: error.message }, { status: error.status });
    }
    console.error('[detailing/early-starts] GET failed:', error);
    return NextResponse.json({ success: false, data: null, error: 'Failed to load early starts' }, { status: 500 });
  }
}
