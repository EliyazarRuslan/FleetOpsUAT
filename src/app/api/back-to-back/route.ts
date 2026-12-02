/**
 * GET /api/back-to-back?jobId=<id>   rows where the job is the source (R's) or B job
 * GET /api/back-to-back?status=OPEN  every OPEN row (Command Center "Needs you")
 *
 * Office read for the Back-To-Back ledger: each row with days pending and
 * the jobs' current statuses (src/server/backToBack/officeList.ts). Exactly
 * one of the two filters. Gate: detailing module view. Table missing → 503.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { BACK_TO_BACK_LIMITS as L } from '@/lib/backToBack/types';
import { requireModuleView } from '@/server/accessControl';
import { backToBackNotSetUpResponse } from '@/server/backToBack/http';
import { backToBackRowsForJob, openBackToBackRows } from '@/server/backToBack/officeList';
import { hasBackToBackTable } from '@/server/backToBack/schema';

const querySchema = z.union([
  z.object({ jobId: z.string().trim().min(1).max(L.jobId), status: z.undefined() }),
  z.object({ status: z.literal('OPEN'), jobId: z.undefined() }),
]);

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireModuleView(request, 'detailing');
    const sp = request.nextUrl.searchParams;
    const parsed = querySchema.safeParse({ jobId: sp.get('jobId') ?? undefined, status: sp.get('status') ?? undefined });
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Pass jobId, or status=OPEN' }, { status: 400 });
    }
    if (!(await hasBackToBackTable(await getReadPool()))) return backToBackNotSetUpResponse();
    const data = parsed.data.jobId
      ? await backToBackRowsForJob(parsed.data.jobId)
      : await openBackToBackRows();
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[back-to-back list] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load Back-To-Back' }, { status: 500 });
  }
}
