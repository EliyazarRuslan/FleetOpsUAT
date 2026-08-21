import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { db } from '@/server/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { attachClaimPhotos } from '@/server/customerClaims';
import { putUpload } from '@/server/sharepoint/store';

/**
 * POST /api/mobile/photos  (multipart/form-data)
 *
 * Generic mobile photo upload used by PhotoUploadWorker. Fields:
 *   - `photo`          (required) the image file
 *   - `reportId`       (optional) remote breakdown_reports.id to attach to —
 *     when present the photo is linked so it surfaces on the web Recoveries card.
 *   - `clientReportId` (optional) device-minted id shared with the breakdown
 *     report. Used when a photo replays from the offline queue before the real
 *     report id exists: if the report already landed we attach immediately;
 *     otherwise we store the photo tagged with this id (unattached) so the
 *     report-create reconcile can link it once the report lands.
 *   - `vehicleNumber`  (optional) plate for SharePoint folder
 *     `FleetOps/{plate}/…`. When omitted, resolved from `jobId` (detailing
 *     job) or a linked report; otherwise `_unlinked`.
 *   - `jobId`          (optional) fc_detailing_jobs.id — used to look up
 *     the plate when `vehicleNumber` is not sent.
 *
 * Returns { success, data: "<publicUrl>" } — the worker stores `data` as the
 * remote photo reference. Bytes go to SharePoint when SHAREPOINT_ENABLED=true.
 */
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set<string>([
  'image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
]);

const SAFE_ID = /^[A-Za-z0-9_-]{1,120}$/;

function isSafeId(value: string): boolean {
  return SAFE_ID.test(value);
}

function extensionFor(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
    case 'image/jpg': return 'jpg';
    case 'image/png': return 'png';
    case 'image/webp': return 'webp';
    case 'image/heic': return 'heic';
    case 'image/heif': return 'heif';
    default: return 'jpg';
  }
}

async function plateFromDetailingJob(jobId: string): Promise<string | null> {
  const pool = await getReadPool();
  const vr = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ vehicle_number: string | null }>(
      `SELECT TOP 1 vehicle_number FROM fc_detailing_jobs WHERE id = @id`,
    );
  const plate = vr.recordset[0]?.vehicle_number?.trim();
  return plate ? plate.toUpperCase() : null;
}

export async function POST(request: NextRequest) {
  try {
    const user = await getMobileUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ success: false, error: 'Expected multipart/form-data' }, { status: 400 });
    }

    const entry = form.get('photo');
    if (!entry || typeof entry === 'string') {
      return NextResponse.json({ success: false, error: 'Missing photo field' }, { status: 400 });
    }
    const file = entry as File;
    if (file.size <= 0) {
      return NextResponse.json({ success: false, error: 'Empty file' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ success: false, error: 'File exceeds 10MB limit' }, { status: 413 });
    }

    const mime = (file.type || '').toLowerCase() || 'image/jpeg';
    if (!ALLOWED_MIME.has(mime)) {
      return NextResponse.json({ success: false, error: `Unsupported file type: ${mime}` }, { status: 415 });
    }

    const vehicleRaw = form.get('vehicleNumber');
    const vehicleFromForm =
      typeof vehicleRaw === 'string' && vehicleRaw.trim() ? vehicleRaw.trim().toUpperCase() : null;
    const jobIdRaw = form.get('jobId');
    const jobId =
      typeof jobIdRaw === 'string' && jobIdRaw.trim() && isSafeId(jobIdRaw.trim())
        ? jobIdRaw.trim()
        : null;

    const claimIdRaw = form.get('claimId');
    const claimId =
      typeof claimIdRaw === 'string' && claimIdRaw.trim() ? claimIdRaw.trim() : null;
    const clientClaimIdRaw = form.get('clientClaimId');
    const clientClaimId =
      typeof clientClaimIdRaw === 'string' && clientClaimIdRaw.trim()
        ? clientClaimIdRaw.trim()
        : null;

    if (claimId && !isSafeId(claimId)) {
      return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    }
    if (clientClaimId && !isSafeId(clientClaimId)) {
      return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const ext = extensionFor(mime);

    let vehicleNumber = vehicleFromForm;
    if (!vehicleNumber && jobId) {
      try {
        vehicleNumber = await plateFromDetailingJob(jobId);
      } catch (err) {
        console.error('[mobile-photos] job plate lookup failed:', err);
      }
    }

    if (claimId || clientClaimId) {
      const folder = claimId ?? 'unlinked';
      const filename = `${randomUUID()}.${ext}`;
      const relativeKey = `claim-photos/${folder}/${filename}`;
      const stored = await putUpload({
        buffer,
        mimeType: mime,
        category: 'claim-photos',
        vehicleNumber,
        extension: ext,
        relativeKey,
      });
      const publicUrl = stored.appUrl;

      if (claimId) {
        await attachClaimPhotos(claimId, [publicUrl]);
      } else if (clientClaimId) {
        const pool = await getPool();
        await pool
          .request()
          .input('client_claim_id', sql.NVarChar(100), clientClaimId)
          .input('url', sql.NVarChar(500), publicUrl)
          .query(`
            INSERT INTO fc_customer_claim_photos (claim_id, client_claim_id, url, created_at)
            VALUES (NULL, @client_claim_id, @url, SYSDATETIME())
          `);
      }

      return NextResponse.json({ success: true, data: publicUrl }, { status: 201 });
    }

    const reportIdRaw = form.get('reportId');
    const reportId = typeof reportIdRaw === 'string' && reportIdRaw.trim() ? reportIdRaw.trim() : null;
    const clientReportIdRaw = form.get('clientReportId');
    const clientReportId =
      typeof clientReportIdRaw === 'string' && clientReportIdRaw.trim()
        ? clientReportIdRaw.trim()
        : null;

    if (reportId && !isSafeId(reportId)) {
      return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    }
    if (clientReportId && !isSafeId(clientReportId)) {
      return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    }

    let linkedReportId: string | null = null;
    if (reportId) {
      const report = await db.breakdownReport.findUnique({
        where: { id: reportId },
        select: { id: true, mobileUserId: true, vehicleNumber: true },
      });
      if (report && report.mobileUserId === user.id) {
        linkedReportId = report.id;
        if (!vehicleNumber && report.vehicleNumber) vehicleNumber = report.vehicleNumber;
      }
    }

    if (!linkedReportId && clientReportId) {
      const report = await db.breakdownReport.findFirst({
        where: { mobileUserId: user.id, clientReportId },
        select: { id: true, vehicleNumber: true },
      });
      if (report) {
        linkedReportId = report.id;
        if (!vehicleNumber && report.vehicleNumber) vehicleNumber = report.vehicleNumber;
      }
    }

    const folder = linkedReportId ?? 'unlinked';
    const filename = `${randomUUID()}.${ext}`;
    // Bare detailing / voucher-sig uploads historically used breakdown-photos/unlinked.
    // Keep that URL shape so existing clients and XSS allowlists stay valid.
    const relativeKey = `breakdown-photos/${folder}/${filename}`;
    const category = linkedReportId || clientReportId ? 'breakdown-photos' : 'mobile-photos';
    const stored = await putUpload({
      buffer,
      mimeType: mime,
      category,
      vehicleNumber,
      extension: ext,
      relativeKey,
    });
    const publicUrl = stored.appUrl;

    if (linkedReportId || clientReportId) {
      await db.breakdownReportPhoto.create({
        data: {
          breakdownReportId: linkedReportId,
          clientReportId: linkedReportId ? null : clientReportId,
          url: publicUrl,
          mimeType: mime,
          sizeBytes: buffer.length,
        },
      });
    }

    return NextResponse.json({ success: true, data: publicUrl }, { status: 201 });
  } catch (error) {
    console.error('[mobile-photos] Error:', error);
    return NextResponse.json({ success: false, error: 'Failed to upload photo' }, { status: 500 });
  }
}
