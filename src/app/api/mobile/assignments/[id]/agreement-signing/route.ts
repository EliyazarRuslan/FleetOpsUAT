/**
 * GET /api/mobile/assignments/[id]/agreement-signing — the job's agreement as
 * the phone needs it to sign offline: document hash, upright box and page
 * size, page image URLs, prefill and whether the caller may sign now.
 * `{ signing: null }` when there is nothing for the phone (none, or still being placed).
 * A stamp that failed (30 s ago) or never finished (60 s ago) is retried after the answer.
 */
import { getPool } from '@/lib/db';
import { NextResponse, type NextRequest } from 'next/server';
import { finishStamp } from '@/server/agreementSigning/finishStamp';
import { stampRetryDue } from '@/server/agreementSigning/stampRetry';
import { mobileSigningRoute } from '@/server/agreementSigning/mobileAccess';
import { mobileView, phoneSees } from '@/server/agreementSigning/mobileView';
import { runAfter } from '@/server/agreementSigning/routeKit';
import { getActiveForJob } from '@/server/agreementSigning/store';

export function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return mobileSigningRoute(request, context, 'read', 'get', async ({ pool, access }) => {
    const row = await getActiveForJob(pool, access.jobId);
    // The phone polls while the stamp is outstanding: a failed or stranded stamp is retried here.
    if (row && stampRetryDue(row)) runAfter(async () => finishStamp(await getPool(), row.id));
    const signing = phoneSees(row) ? await mobileView(pool, row, access.canSign) : null;
    return NextResponse.json({ success: true, data: { signing } }, { headers: { 'Cache-Control': 'private, no-store' } });
  });
}
