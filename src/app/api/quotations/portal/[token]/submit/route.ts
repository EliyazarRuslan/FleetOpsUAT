import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { generateQuotationRef } from '@/lib/vendorPortal/ref';
import { getPool, sql } from '@/lib/db';
import { getDb } from '@/server/db';
import { putStorageFile } from '@/server/sharepoint/store';
import { insertQuotation, getQuotationById } from '@/server/workshopQuotations';
import { checkRateLimit } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/client-ip';
import { declaredMatches, sniffType } from '@/server/vendorPortal/uploads';
import { hasVendorPortalSchema } from '@/server/vendorPortal/schema';
import {
  verifyQuotationToken,
  incrementTokenSubmissions,
  computeQuotationTotals,
} from '@/server/quotationPortal';
import * as engine from '@/server/workflow';

const MAX_SIZE = 15 * 1024 * 1024;
const EXT_BY_MIME: Record<string, string> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png',
  'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif',
};

const itemsSchema = z
  .array(
    z.object({
      description: z.string().min(1).max(500),
      quantity: z.number().positive().max(99_999),
      unitPrice: z.number().min(0).max(9_999_999),
    }),
  )
  .min(1)
  .max(50);

const VENDOR_PORTAL_JOB = 'This job is handled in the vendor portal';

/** A job released to a portal vendor takes quotes only through the vendor portal. */
async function handledInVendorPortal(workshopJobId: string): Promise<boolean> {
  const pool = await getPool();
  if (!(await hasVendorPortalSchema(pool))) return false;
  const r = await pool
    .request()
    .input('id', sql.NVarChar(100), workshopJobId)
    .query('SELECT vendor_id FROM workshop_jobs WHERE id = @id');
  const vendorId = (r.recordset as { vendor_id?: unknown }[] | undefined)?.[0]?.vendor_id;
  return vendorId != null && String(vendorId).trim() !== '';
}

/**
 * POST /api/quotations/portal/[token]/submit — public (no login). A workshop
 * submits line items (+ optional PDF) which become a PENDING quotation on the
 * linked workshop job and enter the GB_QUOTA approval workflow.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;

    // Rate-limit by client IP — this is a public, unauthenticated endpoint, so
    // throttle both abuse and token-guessing. getClientIp takes the proxy-set
    // (rightmost) X-Forwarded-For hop; the leftmost one is client-forged.
    const rl = await checkRateLimit(`qportal-submit:${getClientIp(request)}`);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many attempts. Please wait a few minutes and try again.' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.resetIn / 1000)) } },
      );
    }

    const verified = await verifyQuotationToken(token);
    if (!verified) {
      return NextResponse.json({ success: false, error: 'This quotation link is invalid or has expired.' }, { status: 404 });
    }

    const db = getDb();
    const job = await db.workshopJob.findUnique({
      where: { id: verified.workshopJobId },
      select: {
        id: true,
        status: true,
        workOrderNumber: true,
        vehicle: { select: { vehicleNumber: true, customerName: true } },
      },
    });
    if (!job) return NextResponse.json({ success: false, error: 'Workshop job no longer exists.' }, { status: 404 });
    if (job.status === 'COMPLETED' || job.status === 'CANCELLED') {
      return NextResponse.json({ success: false, error: 'This job is closed; quotations can no longer be submitted.' }, { status: 400 });
    }
    if (await handledInVendorPortal(job.id)) {
      return NextResponse.json({ success: false, error: VENDOR_PORTAL_JOB }, { status: 409 });
    }

    const form = await request.formData();
    const itemsRaw = form.get('items');
    const notes = (form.get('notes') as string | null)?.slice(0, 2000) || null;
    const file = form.get('file') as File | null;

    let parsedItems: z.infer<typeof itemsSchema>;
    try {
      parsedItems = itemsSchema.parse(JSON.parse(String(itemsRaw ?? '[]')));
    } catch {
      return NextResponse.json({ success: false, error: 'Add at least one valid line item.' }, { status: 400 });
    }

    // Optional PDF/scan upload.
    let pdfUrl: string | null = null;
    if (file && file.size > 0) {
      if (file.size > MAX_SIZE) {
        return NextResponse.json({ success: false, error: 'File too large. Maximum 15MB.' }, { status: 400 });
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      // Type by magic bytes, and it must agree with what the browser declared.
      const sniffed = sniffType(buffer.subarray(0, 16));
      if (!sniffed || !declaredMatches(file.type, sniffed)) {
        return NextResponse.json({ success: false, error: 'File type not allowed. Use PDF, JPEG, PNG, WebP or HEIC.' }, { status: 400 });
      }
      const ext = EXT_BY_MIME[sniffed];
      const subPath = `quotation-portal/${job.id}/${randomBytes(10).toString('hex')}.${ext}`;
      await putStorageFile({
        buffer,
        mimeType: sniffed,
        category: 'quotation-portal',
        vehicleNumber: job.vehicle?.vehicleNumber ?? null,
        subPath,
      });
      pdfUrl = `/api/files/${subPath}`;
    }

    const totals = computeQuotationTotals(parsedItems);

    const quotationId = await insertQuotation({
      quotationRef: generateQuotationRef(),
      workshopJobId: job.id,
      woNum: job.workOrderNumber ? job.workOrderNumber.slice(0, 30) : null,
      vehicleRegno: job.vehicle?.vehicleNumber ? job.vehicle.vehicleNumber.slice(0, 20) : null,
      customerName: job.vehicle?.customerName ?? null,
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      validUntil: null,
      notes,
      createdBy: verified.createdBy,
      assignedApprover: null,
      items: totals.items,
    });

    // Stamp source + attached PDF (columns added by add-quotation-portal-columns.ts).
    const pool = await getPool();
    await pool
      .request()
      .input('id', sql.Int, quotationId)
      .input('pdf', sql.NVarChar(500), pdfUrl)
      .query(`UPDATE quotations SET pdf_url = @pdf, source = 'WORKSHOP_PORTAL' WHERE id = @id`)
      .catch((e) => console.error('[quotation portal] pdf/source stamp failed:', e));

    await db.workshopJob.update({
      where: { id: job.id },
      data: { quotationStatus: 'PENDING', quotationAmount: totals.totalAmount },
    }).catch((e) => console.error('[quotation portal] job cache update failed:', e));

    // Enter the QUOTATION approval workflow (best-effort — never fail the submit).
    try {
      const started = await engine.startInstance({
        objectType: 'QUOTATION',
        objectId: String(quotationId),
        initiatedBy: verified.createdBy,
      });
      if (!started.success) console.error('[quotation portal] workflow start:', started.error);
    } catch (e) {
      console.error('[quotation portal] workflow start:', e);
    }

    await incrementTokenSubmissions(token).catch(() => {});

    const data = await getQuotationById(quotationId);
    return NextResponse.json({ success: true, data: { quotationRef: data?.quotationRef, totalAmount: totals.totalAmount } }, { status: 201 });
  } catch (error) {
    console.error('[quotation portal submit]', error);
    return NextResponse.json({ success: false, error: 'Submission failed. Please try again.' }, { status: 500 });
  }
}
