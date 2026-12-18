/** GET /api/mobile/assignments/[id]/agreement-signing/signed — the stamped PDF of the job's signed agreement. */
import { NextResponse, type NextRequest } from 'next/server';
import { mobileSigningRoute } from '@/server/agreementSigning/mobileAccess';
import { readSignedCopy } from '@/server/agreementSigning/mobileView';
import { notFound } from '@/server/agreementSigning/routeKit';
import { getActiveForJob } from '@/server/agreementSigning/store';

export function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return mobileSigningRoute(request, context, 'read', 'signed copy', async ({ pool, access }) => {
    const row = await getActiveForJob(pool, access.jobId);
    const v = request.nextUrl.searchParams.get('v');
    if (row && v !== null && v !== row.id) return notFound('Agreement version changed');
    const pdf = row ? await readSignedCopy(row) : null;
    if (!pdf) return notFound('No signed copy');
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="rental-agreement-signed.pdf"',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  });
}
