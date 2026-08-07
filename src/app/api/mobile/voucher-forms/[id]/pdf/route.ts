import { NextRequest, NextResponse } from 'next/server';
import path from 'node:path';
import fs from 'node:fs/promises';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getVoucherFormWithOwner } from '@/server/vehicleVoucherForms/store';
import { parseVoucherId } from '@/server/vehicleVoucherForms/schemas';

/**
 * GET /api/mobile/voucher-forms/[id]/pdf — stream the caller's signed voucher
 * PDF with a real `application/pdf` content type.
 *
 * Exists because the raw `/uploads/…` static path is served by whatever sits
 * in front of the app (UAT's reverse proxy returns it as
 * `application/octet-stream`, which mobile Safari renders as garbage text).
 * Serving through the app pins the MIME type and keeps the mobile
 * ownership check on the document itself.
 */

// Server-issued shape only (see generate route) — anything else is rejected
// before touching the filesystem, so a tampered DB value can't traverse paths.
const PDF_URL_SHAPE = /^\/uploads\/voucher-forms\/(\d{1,10})\/([0-9a-f-]{36})\.pdf$/;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const id = parseVoucherId((await params).id);
    if (id === null) {
      return NextResponse.json({ success: false, error: 'Invalid voucher id' }, { status: 400 });
    }

    const found = await getVoucherFormWithOwner(id);
    if (!found || found.createdByMobileUser !== mobileUser.id) {
      return NextResponse.json({ success: false, error: 'Voucher not found' }, { status: 404 });
    }
    const form = found.form;

    const match = form.pdfUrl ? PDF_URL_SHAPE.exec(form.pdfUrl) : null;
    if (form.status !== 'SIGNED' || !match || Number(match[1]) !== form.id) {
      return NextResponse.json(
        { success: false, error: 'Voucher has no generated PDF' },
        { status: 404 },
      );
    }

    const filePath = path.join(
      process.cwd(), 'public', 'uploads', 'voucher-forms', String(form.id), `${match[2]}.pdf`,
    );
    const bytes = await fs.readFile(filePath).catch(() => null);
    if (!bytes) {
      // Row exists but the file lives on another environment's disk (shared
      // DB, per-host uploads) or was removed — 404 with a hint, not a 500.
      return NextResponse.json(
        { success: false, error: 'PDF file not found on this server' },
        { status: 404 },
      );
    }

    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${form.voucherNo}.pdf"`,
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (error) {
    console.error('[voucher-form pdf] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load voucher PDF' },
      { status: 500 },
    );
  }
}
