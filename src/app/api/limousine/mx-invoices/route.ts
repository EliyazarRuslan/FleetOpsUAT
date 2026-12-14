import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError, getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { INVOICE_JOB_KINDS } from '@/lib/limoInvoice/types';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { hasLimoInvoiceSchema, MISSING_LIMO_INVOICE_SCHEMA } from '@/server/limoInvoice/schema';
import { invoicingUnavailable, requestInvoice } from '@/server/limoInvoice/service';
import { listInvoices, toInvoiceSummary } from '@/server/limoInvoice/store';
import type { Role } from '@/types/auth';

// Limousine / Chauffeur job → Maximo invoice. Creating one is a finance action:
// `bookings · invoice` is a sensitive action in Access Control.
const INVOICE_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'customer_service'];

const postSchema = z.object({
  kind: z.enum(INVOICE_JOB_KINDS),
  jobId: z.string().uuid('Job not found'),
  // The pre-GST total the user saw and confirmed; the server refuses when the job no longer adds up to it.
  total: z.string().regex(/^\d{1,10}\.\d{2}$/, 'Open the invoice again and confirm its total'),
});

const isJson = (request: NextRequest): boolean => (request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json');

/** GET — every job's invoice (number + send state), for the job lists. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const pool = await getReadPool();
    if (!(await hasLimoInvoiceSchema(pool))) {
      return NextResponse.json({ success: true, data: [], unavailable: MISSING_LIMO_INVOICE_SCHEMA });
    }
    const rows = await listInvoices(pool);
    return NextResponse.json({ success: true, data: rows.map(toInvoiceSummary), unavailable: invoicingUnavailable() });
  } catch (error) {
    console.error('[limousine mx-invoices GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load invoices' }, { status: 500 });
  }
}

/** POST { kind, jobId, total } — queue the completed job's invoice for Maximo (or retry a failed one). */
export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'bookings', 'invoice', { legacyRoles: INVOICE_ROLES });
    // Only a JSON request: a form on another page cannot send one, so it cannot create an invoice.
    if (!isJson(request)) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 415 });
    const parsed = postSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid request' }, { status: 400 });
    const { kind, jobId, total } = parsed.data;

    const result = await requestInvoice(kind, jobId, user.userId, total);
    if (!result.ok) return NextResponse.json({ success: false, error: result.error }, { status: result.status });

    if (result.queued !== 'already') {
      logActionAudit(user, {
        action: 'CREATE', module: 'bookings', recordTable: 'fc_limousine_mx_invoices', recordId: jobId,
        summary: `${result.queued === 'retry' ? 'Retried' : 'Requested'} Maximo invoice for ${kind === 'CHAUFFEUR' ? 'chauffeur' : 'limousine'} job #${result.invoice.jobCode} — S$${result.invoice.expectedPreTax} before GST, customer ${result.invoice.mxCustomer}`,
      }).catch((e) => console.error('[limousine mx-invoices POST] audit failed:', e));
    }
    return NextResponse.json({ success: true, data: result.invoice, queued: result.queued });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    console.error('[limousine mx-invoices POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to create the invoice' }, { status: 500 });
  }
}
