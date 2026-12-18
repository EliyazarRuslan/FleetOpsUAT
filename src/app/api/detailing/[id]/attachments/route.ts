/**
 * Detailing job attachments — the web (CCE) side of the photo trail mobile
 * already writes.
 *
 *   GET  /api/detailing/[id]/attachments — uploader + timestamp for the job's
 *        web-uploaded files, so the Attachment grid can caption them the way
 *        mobile photos are captioned from their workshop pair.
 *   POST /api/detailing/[id]/attachments — multipart upload (images + PDF).
 *
 * Files land in the same store /api/uploads writes to and are served back
 * through /api/uploads/[id]; the job link is the `/api/uploads/<id>` URL
 * appended to fc_detailing_jobs.photo_urls, which is exactly what the mobile
 * report mirror writes. Nothing here trusts a client-supplied path: the route
 * mints every URL it stores.
 */

import { isPdfFile } from '@/lib/agreementSigning/pdfCandidate';
import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction, requireModuleView } from '@/server/accessControl';
import { getReadPool, getPool, sql } from '@/lib/db';
import { db } from '@/server/db';
import { agreementSigningEnabled } from '@/lib/agreementSigning/flag';
import { inspectPdf } from '@/server/agreementSigning/scan';
import { agreementSigningReady } from '@/server/agreementSigning/schema';
import {
  isSigningLinked, prepareSigning, signingFailure, signingTilesForJob, startSigningForUpload,
} from '@/server/agreementSigning/upload';
import { logActionAudit } from '@/server/audit';
import { mergeDetailingJobPhotoUrls, parsePhotoUrls, removeDetailingJobPhoto } from '@/server/detailingPhotos';
import {
  ATTACHMENT_EXT_BY_MIME,
  MAX_ATTACHMENTS_PER_REQUEST,
  MAX_ATTACHMENT_BYTES,
  isStorableAttachmentUrl,
  photoIdFromUploadUrl,
} from '@/lib/detailingAttachments';
import { mapExtraAppUrl, putStorageFile } from '@/server/sharepoint/store';

/** Pre-v2 allowlist: the desks that work a detailing job day to day. */
const UPLOAD_ROLES = [
  'super_admin', 'branch_manager', 'cce', 'customer_service', 'traffic_controller',
] as const;

/** Photo.category for web-side detailing uploads — distinguishes them from
 *  the vehicle/breakdown/workshop buckets /api/uploads writes. */
const PHOTO_CATEGORY = 'detailing';

/** Validated at the boundary from each File's descriptor — a multipart part
 *  can't be zod-parsed directly, but its name/type/size can. */
const attachmentSchema = z.object({
  name: z.string().max(400),
  type: z
    .string()
    .refine((t) => t in ATTACHMENT_EXT_BY_MIME, 'File type not allowed. Use JPEG, PNG, WebP, HEIC or PDF.'),
  size: z
    .number()
    .int()
    .positive('Empty file')
    .max(MAX_ATTACHMENT_BYTES, 'File too large. Maximum 10MB.'),
});

async function jobExists(pool: sql.ConnectionPool, id: string): Promise<boolean> {
  const result = await pool
    .request()
    .input('id', sql.NVarChar(100), id)
    .query('SELECT TOP (1) id FROM fc_detailing_jobs WHERE id = @id');
  return result.recordset.length > 0;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireModuleView(request, 'detailing');

    const { id } = await params;
    const pool = await getReadPool();
    const row = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query<{ photo_urls: string | null }>(
        'SELECT photo_urls FROM fc_detailing_jobs WHERE id = @id',
      );
    if (row.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Detailing job not found' }, { status: 404 });
    }

    // Only `/api/uploads/<id>` URLs have a Photo row behind them; mobile's
    // static `/uploads/...` paths carry their metadata in workshop_scopes.
    const photoIds = parsePhotoUrls(row.recordset[0].photo_urls)
      .map(photoIdFromUploadUrl)
      .filter((v): v is string => v !== null);
    const tiles = await agreementSigningReady(pool)
      ? { signings: await signingTilesForJob(pool, id) } : {};
    if (photoIds.length === 0) {
      return NextResponse.json({ success: true, data: [], ...tiles });
    }

    const photos = await db.photo.findMany({
      where: { id: { in: photoIds } },
      select: {
        id: true,
        mimeType: true,
        createdAt: true,
        uploadedBy: { select: { fullName: true, email: true } },
      },
    });

    return NextResponse.json({
      success: true,
      data: photos.map((p) => ({
        url: `/api/uploads/${p.id}`,
        mimeType: p.mimeType,
        uploadedBy: p.uploadedBy?.fullName || p.uploadedBy?.email || null,
        uploadedAt: p.createdAt.toISOString(),
      })),
      ...tiles,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[detailing-attachments GET]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load attachments' },
      { status: 500 },
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'detailing', 'upload-attachment', {
      legacyRoles: [...UPLOAD_ROLES],
    });

    const { id } = await params;
    const readPool = await getReadPool();
    if (!(await jobExists(readPool, id))) {
      return NextResponse.json({ success: false, error: 'Detailing job not found' }, { status: 404 });
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Expected multipart/form-data' },
        { status: 400 },
      );
    }

    // `files` is the documented field; `file` accepted so a single-file caller
    // doesn't have to know the plural.
    const files = [...formData.getAll('files'), ...formData.getAll('file')].filter(
      (v): v is File => typeof v !== 'string' && v !== null,
    );
    if (files.length === 0) {
      return NextResponse.json({ success: false, error: 'No file provided' }, { status: 400 });
    }
    if (files.length > MAX_ATTACHMENTS_PER_REQUEST) {
      return NextResponse.json(
        { success: false, error: `Too many files. Maximum ${MAX_ATTACHMENTS_PER_REQUEST} per upload.` },
        { status: 400 },
      );
    }

    for (const file of files) {
      const parsed = attachmentSchema.safeParse({
        name: file.name,
        type: isPdfFile(file, true) ? 'application/pdf' : file.type.toLowerCase(),
        size: file.size,
      });
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0].message },
          { status: 400 },
        );
      }
      // A filename alone must never promote an unknown file to a stored PDF.
      if (parsed.data.type === 'application/pdf' && file.type.toLowerCase() !== parsed.data.type) {
        const pdf = await inspectPdf(new Uint8Array(await file.arrayBuffer()));
        if (!pdf.ok) return NextResponse.json({ success: false, error: pdf.message }, { status: 400 });
      }
    }

    // Write pool: the active-signing check must see rows committed moments ago.
    const selection = await prepareSigning(await getPool(), id, formData.get('signFlags'), files);
    let candidate: { photoId: string; url: string; bytes: Buffer; filename: string } | undefined;
    const urls: string[] = [];
    // Plate for SharePoint folder — unknown → _unlinked.
    let vehicleNumber: string | null = null;
    try {
      const pool = await getPool();
      const vr = await pool
        .request()
        .input('id', sql.NVarChar(100), id)
        .query<{ vehicle_number: string | null }>(
          `SELECT TOP 1 vehicle_number FROM fc_detailing_jobs WHERE id = @id`,
        );
      vehicleNumber = vr.recordset[0]?.vehicle_number ?? null;
    } catch {
      // Best-effort — upload still proceeds under _unlinked.
    }

    for (const [index, file] of files.entries()) {
      const mimeType = isPdfFile(file, true) ? 'application/pdf' : file.type.toLowerCase();
      const ext = ATTACHMENT_EXT_BY_MIME[mimeType];
      const buffer = Buffer.from(await file.arrayBuffer());
      // No untrusted segment in the path: the filename is minted here and the
      // job id never reaches the filesystem.
      const filename = `photos/${PHOTO_CATEGORY}/${Date.now()}-${randomBytes(8).toString('hex')}.${ext}`;
      const stored = await putStorageFile({
        buffer,
        mimeType,
        category: PHOTO_CATEGORY,
        vehicleNumber,
        subPath: filename,
      });

      const photo = await db.photo.create({
        data: {
          category: PHOTO_CATEGORY,
          filename: stored.subPath,
          mimeType,
          sizeBytes: file.size,
          // Back-reference: Photo has no detailing FK, so the job id lives in
          // the caption the way /api/uploads uses it for free-text context.
          caption: `Detailing job ${id}`.slice(0, 500),
          uploadedByUserId: user.userId,
        },
      });

      const url = `/api/uploads/${photo.id}`;
      if (stored.driveItemId) {
        await mapExtraAppUrl({
          driveItemId: stored.driveItemId,
          appUrl: url,
          vehicleNumber,
          category: PHOTO_CATEGORY,
          contentType: mimeType,
        });
      }
      // Defensive: the column is rendered as src/href, so nothing that fails
      // the upload-path guard may be persisted, minted here or not.
      if (!isStorableAttachmentUrl(url)) {
        return NextResponse.json({ success: false, error: 'Upload failed' }, { status: 500 });
      }
      if (selection && 'index' in selection && selection.index === index) {
        candidate = { photoId: photo.id, url, bytes: buffer, filename: file.name };
      }
      urls.push(url);
    }

    const merged = await mergeDetailingJobPhotoUrls(id, urls);
    if (!merged) {
      return NextResponse.json({ success: false, error: 'Detailing job not found' }, { status: 404 });
    }

    await logActionAudit(user, {
      action: 'UPDATE',
      module: 'detailing',
      recordTable: 'fc_detailing_jobs',
      recordId: id,
      fieldName: 'photo_urls',
      newValue: urls.join(', ').slice(0, 2000),
      summary: `Uploaded ${urls.length} attachment${urls.length === 1 ? '' : 's'}`,
    });

    // Only create a signing once the original is attached, including in a mixed batch.
    const uploaded = { success: true, data: { added: urls.length, urls } };
    if (!selection) return NextResponse.json(uploaded, { status: 201 });
    if ('error' in selection) return NextResponse.json({ ...uploaded, signing: selection }, { status: 201 });
    try {
      if (!candidate) throw new Error('Missing selected attachment');
      const result = await startSigningForUpload(await getPool(), {
        ...candidate, jobId: id, actor: String(user.userId),
      }, selection.check);
      if ('error' in result) return NextResponse.json({ ...uploaded, signing: result }, { status: 201 });
      // The handover warning only makes sense once a signing actually exists.
      const warning = selection.check.warning ? { warning: selection.check.warning } : {};
      return NextResponse.json(
        { ...uploaded, signing: { id: result.id, status: 'placing' }, ...warning }, { status: 201 },
      );
    } catch (error) {
      return NextResponse.json({ ...uploaded, signing: signingFailure(error) }, { status: 201 });
    }
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[detailing-attachments POST]', error);
    return NextResponse.json({ success: false, error: 'Upload failed' }, { status: 500 });
  }
}

const deleteSchema = z.object({
  url: z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Attachment URL must be an /uploads/ path'),
});

/**
 * DELETE /api/detailing/:id/attachments  { url }
 *
 * Detach one attachment (photo / video / PDF) from the job — wrong file
 * uploaded, duplicate, etc. Reference-only removal across photo_urls, the
 * Vehicle Checklist slots and the visit pairs; stored bytes are kept for the
 * audit trail. Gated by the `delete-attachment` module action.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'detailing', 'delete-attachment', {
      legacyRoles: [...UPLOAD_ROLES],
    });
    const { id } = await params;
    const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid body' },
        { status: 400 },
      );
    }

    if (agreementSigningEnabled()) {
      // Write pool: a signing created seconds ago must still block the detach.
      const pool = await getPool();
      if (await agreementSigningReady(pool) && await isSigningLinked(pool, id, parsed.data.url)) {
        return NextResponse.json({
          success: false, code: 'AGREEMENT_SIGN_LINKED', error: 'Void it instead',
        }, { status: 409 });
      }
    }

    const result = await removeDetailingJobPhoto(id, parsed.data.url);
    if (result === 'NOT_FOUND') {
      return NextResponse.json({ success: false, error: 'Detailing job not found' }, { status: 404 });
    }
    if (!result.removed) {
      return NextResponse.json({ success: false, error: 'Attachment is not on this job' }, { status: 404 });
    }

    await logActionAudit(user, {
      action: 'DELETE',
      module: 'detailing',
      recordTable: 'fc_detailing_jobs',
      recordId: id,
      fieldName: result.from.join(','),
      oldValue: parsed.data.url,
      summary: 'Removed 1 attachment',
    });

    return NextResponse.json({ success: true, data: { url: parsed.data.url } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[detailing-attachments DELETE]', error);
    return NextResponse.json({ success: false, error: 'Failed to remove attachment' }, { status: 500 });
  }
}
