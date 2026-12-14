import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { INVOICE_JOB_KINDS } from '@/lib/limoInvoice/types';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { sendInvoiceNow } from '@/server/limoInvoice/service';
import type { Role } from '@/types/auth';

// "Send now" on a queued Maximo invoice that waits for its next automatic try.
// It hurries an invoice someone already confirmed, so it asks for the same
// sensitive action that creates one: `bookings · invoice`.
const INVOICE_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'customer_service'];

const postSchema = z.object({
  kind: z.enum(INVOICE_JOB_KINDS),
  jobId: z.string().uuid('Job not found'),
});

const isJson = (request: NextRequest): boolean => (request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json');

/** POST { kind, jobId } — send the job's waiting invoice on the sender's next tick. */
export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'bookings', 'invoice', { legacyRoles: INVOICE_ROLES });
    // Only a JSON request: a form on another page cannot send one.
    if (!isJson(request)) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 415 });
    const parsed = postSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid request' }, { status: 400 });
    const { kind, jobId } = parsed.data;

    const result = await sendInvoiceNow(kind, jobId);
    if (!result.ok) return NextResponse.json({ success: false, error: result.error }, { status: result.status });

    // Already on its way (a second click): nothing was changed, so nothing to record.
    if (result.hurried) {
      logActionAudit(user, {
        action: 'UPDATE', module: 'bookings', recordTable: 'fc_limousine_mx_invoices', recordId: jobId,
        summary: `Sent the queued Maximo invoice for ${kind === 'CHAUFFEUR' ? 'chauffeur' : 'limousine'} job #${result.invoice.jobCode} now, ahead of its retry (try ${result.invoice.attempts + 1})`,
      }).catch((e) => console.error('[limousine mx-invoices send-now POST] audit failed:', e));
    }
    return NextResponse.json({ success: true, data: result.invoice });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    console.error('[limousine mx-invoices send-now POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to send the invoice now' }, { status: 500 });
  }
}
