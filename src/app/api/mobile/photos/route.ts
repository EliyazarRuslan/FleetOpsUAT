import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/server/db';
import { InvalidMediaError, validateMobileUpload } from '@/server/media/validateUpload';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { attachClaimPhotos } from '@/server/customerClaims';
import { attachReadingPhoto } from '@/server/vehicleReadings/store';
import { putUpload } from '@/server/sharepoint/store';
import {
  IMAGE_MAX_BYTES,
  IMAGE_MIME_TO_EXT,
  VIDEO_MAX_BYTES,
  VIDEO_MIME_TO_EXT,
  isVideoMime,
  mimeForExtension,
} from '@/lib/mediaKind';
import { handleConditionPhoto, isConditionCategory } from './conditionUpload';
import { attachJobPhoto, parseJobPhotoGroup } from './jobAttach';
import { isSafeId, storageKeyFor } from './storageKey';
import { SIGNATURE_IMMUTABLE_CODE, signatureOverwriteVerdict } from '@/server/vehicleVoucherForms/signatureIntegrity';

/**
 * POST /api/mobile/photos  (multipart/form-data)
 *
 * Generic mobile photo / video upload used by PhotoUploadWorker. Fields:
 *   - `photo`          (required) the image (≤10MB) or video (≤100MB) file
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
 *   - `clientPhotoId`  (optional) device-minted id for THIS photo, sent on the
 *     live upload and reused verbatim when the same photo replays from the
 *     offline queue. It makes the upload idempotent: the stored filename is
 *     derived from it (so a replay overwrites the same bytes instead of
 *     creating a second file) and every DB insert below is guarded on the
 *     resulting url, so a replay adds no second row. Without it the endpoint
 *     behaves as before — a random filename, and nothing to dedupe on.
 *   - `photoGroup`     (optional, with `jobId`) the part of the detailing job
 *     form the photo belongs to: `visit` or a tagged group (`replacement`,
 *     `front`, …). The photo is then attached to that job as it is stored, so
 *     one that uploads late from the phone's queue still reaches its job.
 *   - `category`       (optional) `vehicle-condition` routes the upload to the
 *     stamped condition-photo path (see `conditionUpload.ts`).
 *
 * TRUST BOUNDARY: `clientPhotoId` is client-controlled and the `unlinked/`
 * buckets are shared by every mobile user, so the deterministic key is always
 * scoped by the authenticated caller — as its own path segment,
 * `…/{owner}/{clientPhotoId}.{ext}`. See `ownerSegment` for why.
 *
 * FOLLOW-UP (needs a migration script + sign-off, not done here): the dedupe
 * guards below are `WHERE NOT EXISTS` / find-then-create, which two
 * SIMULTANEOUS requests can both pass under READ COMMITTED. Unique indexes on
 * `fc_customer_claim_photos (client_claim_id, url)` and `(claim_id, url)`, and
 * on `breakdown_report_photos (url)`, would close that at the DB layer. Until
 * then the offline queue's `claimedUntil` claim (see
 * `src/lib/offline/queue.ts`) is what keeps two replayers off the same item.
 *
 * Returns { success, data: "<publicUrl>" } — the worker stores `data` as the
 * remote photo reference. Bytes go to SharePoint when SHAREPOINT_ENABLED=true.
 */
// Photos (downsampled client-side) and short videos (≤60s enforced
// client-side — the server can only cap bytes without a decoder).
const ALLOWED_MIME = new Set<string>([...Object.keys(IMAGE_MIME_TO_EXT), ...Object.keys(VIDEO_MIME_TO_EXT)]);

/** Browser-reported type, falling back to the filename extension — Android
 *  sometimes hands over gallery videos with an empty `type`. */
function resolveMime(file: File): string {
  const reported = (file.type || '').toLowerCase();
  if (reported) return reported;
  const dot = (file.name || '').lastIndexOf('.');
  const fromName = dot >= 0 ? mimeForExtension(file.name.slice(dot + 1)) : null;
  return fromName ?? 'image/jpeg';
}

/**
 * A repeat delivery of a photo already stored — the offline queue replayed an
 * upload the server had in fact applied. Not an error: the response still
 * returns the same url, so the client converges. Logged so the rate is
 * visible in the server log.
 */
function warnDeduped(clientPhotoId: string | null): void {
  console.warn('[mobile-photos] duplicate upload deduped', { clientPhotoId });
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

    let mime = resolveMime(file);
    // Condition photos decode + re-encode through sharp in conditionUpload (415 if undecodable).
    if (isConditionCategory(form)) return await handleConditionPhoto({ form, file, mime, user });
    if (!ALLOWED_MIME.has(mime)) {
      return NextResponse.json({ success: false, error: `Unsupported file type: ${mime}` }, { status: 415 });
    }
    const maxBytes = isVideoMime(mime) ? VIDEO_MAX_BYTES : IMAGE_MAX_BYTES;
    if (file.size > maxBytes) {
      const mb = Math.round(maxBytes / (1024 * 1024));
      return NextResponse.json(
        { success: false, error: `${isVideoMime(mime) ? 'Video' : 'File'} exceeds ${mb}MB limit` },
        { status: 413 },
      );
    }

    const vehicleRaw = form.get('vehicleNumber');
    const vehicleFromForm =
      typeof vehicleRaw === 'string' && vehicleRaw.trim() ? vehicleRaw.trim().toUpperCase() : null;
    const jobIdRaw = form.get('jobId');
    const jobId =
      typeof jobIdRaw === 'string' && jobIdRaw.trim() && isSafeId(jobIdRaw.trim())
        ? jobIdRaw.trim()
        : null;

    // Which part of the job form the photo belongs to — with `jobId`, it is
    // attached to the job here (see jobAttach.ts). An unknown value attaches
    // nothing; the photo itself is never refused over its tag.
    const photoGroup = parseJobPhotoGroup(form.get('photoGroup'));

    const claimIdRaw = form.get('claimId');
    const claimId =
      typeof claimIdRaw === 'string' && claimIdRaw.trim() ? claimIdRaw.trim() : null;
    const clientClaimIdRaw = form.get('clientClaimId');
    const clientClaimId =
      typeof clientClaimIdRaw === 'string' && clientClaimIdRaw.trim()
        ? clientClaimIdRaw.trim()
        : null;

    const clientPhotoIdRaw = form.get('clientPhotoId');
    const clientPhotoId =
      typeof clientPhotoIdRaw === 'string' && clientPhotoIdRaw.trim()
        ? clientPhotoIdRaw.trim()
        : null;

    // Dashboard photo of a vehicle reading (mileage + fuel/EV check): the
    // device reading id it belongs to. The reading may land before or after.
    const readingKeyRaw = form.get('readingKey');
    const readingKey =
      typeof readingKeyRaw === 'string' && readingKeyRaw.trim() ? readingKeyRaw.trim() : null;
    if (readingKey && !isSafeId(readingKey)) {
      return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    }

    if (claimId && !isSafeId(claimId)) {
      return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    }
    if (clientClaimId && !isSafeId(clientClaimId)) {
      return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    }
    // Goes straight into a stored filename — must be a safe id, never a path.
    if (clientPhotoId && !isSafeId(clientPhotoId)) {
      return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    }

    let media;
    try {
      media = await validateMobileUpload(Buffer.from(await file.arrayBuffer()), mime);
    } catch (error) {
      if (!(error instanceof InvalidMediaError)) throw error;
      return NextResponse.json({ success: false, error: error.message }, { status: 415 });
    }
    const { buffer, extension: ext } = media;
    mime = media.mime;
    if (buffer.length > maxBytes) {
      return NextResponse.json({ success: false, error: 'Validated media exceeds size limit' }, { status: 413 });
    }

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
      const key = storageKeyFor(`claim-photos/${folder}`, user.id, clientPhotoId, ext);
      const stored = await putUpload({
        buffer,
        mimeType: mime,
        category: 'claim-photos',
        vehicleNumber,
        extension: ext,
        relativeKey: key.relativeKey,
        sharePointFileName: key.sharePointFileName,
      });
      const publicUrl = stored.appUrl;

      if (claimId) {
        const inserted = await attachClaimPhotos(claimId, [publicUrl]);
        if (inserted === 0) warnDeduped(clientPhotoId);
      } else if (clientClaimId) {
        const pool = await getPool();
        // Guarded insert: a replay of the same `clientPhotoId` produces the
        // same url, so this matches nothing and adds no second row.
        const res = await pool
          .request()
          .input('client_claim_id', sql.NVarChar(100), clientClaimId)
          .input('url', sql.NVarChar(500), publicUrl)
          .query(`
            INSERT INTO fc_customer_claim_photos (claim_id, client_claim_id, url, created_at)
            SELECT NULL, @client_claim_id, @url, SYSDATETIME()
            WHERE NOT EXISTS (
              SELECT 1 FROM fc_customer_claim_photos
              WHERE client_claim_id = @client_claim_id AND url = @url
            )
          `);
        if ((res.rowsAffected[0] ?? 0) === 0) warnDeduped(clientPhotoId);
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
    // Bare detailing / voucher-sig uploads historically used breakdown-photos/unlinked.
    // Keep that URL shape so existing clients and XSS allowlists stay valid.
    const key = storageKeyFor(`breakdown-photos/${folder}`, user.id, clientPhotoId, ext);
    const category = linkedReportId || clientReportId ? 'breakdown-photos' : 'mobile-photos';
    // A key a voucher signature references is never overwritten (security
    // review M1); an identical offline replay still succeeds.
    const verdict = clientPhotoId ? await signatureOverwriteVerdict(`/uploads/${key.relativeKey}`, buffer) : 'write';
    if (verdict === 'refuse') {
      console.error('[mobile-photos] refused overwrite of a signed signature image', { clientPhotoId, userId: user.id });
      return NextResponse.json(
        { success: false, error: 'This signature was already used to sign a voucher and cannot be replaced', code: SIGNATURE_IMMUTABLE_CODE },
        { status: 409 },
      );
    }
    if (verdict === 'unchanged') warnDeduped(clientPhotoId);
    const stored = verdict === 'unchanged' ? { appUrl: `/uploads/${key.relativeKey}` } : await putUpload({
      buffer,
      mimeType: mime,
      category,
      vehicleNumber,
      extension: ext,
      relativeKey: key.relativeKey,
      sharePointFileName: key.sharePointFileName,
    });
    const publicUrl = stored.appUrl;

    if (readingKey) {
      await attachReadingPhoto(await getPool(), { clientReadingId: readingKey, mobileUserId: user.id, url: publicUrl });
    }

    if (jobId && photoGroup) {
      const attached = await attachJobPhoto(jobId, user, photoGroup, publicUrl);
      if (attached === 'not-on-job') {
        console.warn('[mobile-photos] photo stored but not attached: caller is not on the job', { jobId, userId: user.id });
      }
    }

    if (linkedReportId || clientReportId) {
      // A replay of the same `clientPhotoId` lands on the same url — the row
      // is already there, so skip the insert rather than duplicate the photo.
      const existing = await db.breakdownReportPhoto.findFirst({
        where: { url: publicUrl },
        select: { id: true },
      });
      if (existing) {
        warnDeduped(clientPhotoId);
      } else {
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
    }

    return NextResponse.json({ success: true, data: publicUrl }, { status: 201 });
  } catch (error) {
    console.error('[mobile-photos] Error:', error);
    return NextResponse.json({ success: false, error: 'Failed to upload photo' }, { status: 500 });
  }
}
