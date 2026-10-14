import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { requireModuleView } from '@/server/accessControl';
import { hasEarlyJobSchema } from '@/server/claims/earlyJobStore';
import { loadEarlyJobs, type EarlyJobFilter } from '@/server/claims/earlyJobList';
import { EARLY_JOB_AMOUNT, EARLY_JOB_CUTOFF, EARLY_JOB_TAG_LIMIT } from '@/lib/claims/earlyStart';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const META = { cutoff: EARLY_JOB_CUTOFF, tagLimit: EARLY_JOB_TAG_LIMIT, amount: EARLY_JOB_AMOUNT };

function parseFilter(params: URLSearchParams): EarlyJobFilter | null {
  const jobId = params.get('jobId')?.trim();
  if (jobId) return jobId.length <= 100 ? { jobId } : null;
  const date = params.get('date')?.trim() ?? '';
  return DATE_RE.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ? { date } : null;
}

/**
 * GET /api/detailing/early-starts?date=YYYY-MM-DD | ?jobId=<id>
 *
 * Early Job $25 — the board day's tagged jobs (Command Center section) or one
 * job (drawer toggle / Claim card). Command Center viewers read; changing the
 * tag is POST ./decision behind detailing::authorize-early-start.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireModuleView(request, 'detailing');
    const filter = parseFilter(new URL(request.url).searchParams);
    if (!filter) {
      return NextResponse.json({ success: false, data: null, error: 'Pass date=YYYY-MM-DD or jobId' }, { status: 400 });
    }
    const pool = await getReadPool();
    const executor = { request: () => pool.request() };
    if (!(await hasEarlyJobSchema(executor))) {
      return NextResponse.json({ success: true, data: { ...META, items: [] }, error: null });
    }
    const items = await loadEarlyJobs(executor, filter);
    return NextResponse.json({ success: true, data: { ...META, items }, error: null });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, data: null, error: error.message }, { status: error.status });
    }
    console.error('[detailing/early-starts] GET failed:', error);
    return NextResponse.json({ success: false, data: null, error: 'Failed to load early jobs' }, { status: 500 });
  }
}
