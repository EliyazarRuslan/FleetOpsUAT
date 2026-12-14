import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { INVOICE_JOB_KINDS } from '@/lib/limoInvoice/types';
import { previewInvoice } from '@/server/limoInvoice/service';

const querySchema = z.object({
  kind: z.enum(INVOICE_JOB_KINDS),
  jobId: z.string().uuid(),
});

/** GET ?kind=&jobId= — what would be sent to Maximo for the job, what blocks it,
 *  and the invoice it already has. Reads only; sends nothing. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const parsed = querySchema.safeParse({
      kind: request.nextUrl.searchParams.get('kind'),
      jobId: request.nextUrl.searchParams.get('jobId'),
    });
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });

    const preview = await previewInvoice(parsed.data.kind, parsed.data.jobId);
    if (!preview) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    return NextResponse.json({ success: true, data: preview });
  } catch (error) {
    console.error('[limousine mx-invoices preview GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load the invoice preview' }, { status: 500 });
  }
}
