/**
 * GET /api/mobile/assignments/[id]/agreement-signing — the job's agreement as
 * the phone needs it to sign offline: document hash, upright box and page
 * size, page image URLs, prefill and whether the caller may sign now.
 * `{ signing: null }` when there is nothing for the phone (none, or still being placed).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { mobileSigningRoute } from '@/server/agreementSigning/mobileAccess';
import { mobileView, phoneSees } from '@/server/agreementSigning/mobileView';
import { getActiveForJob } from '@/server/agreementSigning/store';

export function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return mobileSigningRoute(request, context, 'get', async ({ pool, access }) => {
    const row = await getActiveForJob(pool, access.jobId);
    const signing = phoneSees(row) ? await mobileView(pool, row, access.canSign) : null;
    return NextResponse.json({ success: true, data: { signing } }, { headers: { 'Cache-Control': 'private, no-store' } });
  });
}
