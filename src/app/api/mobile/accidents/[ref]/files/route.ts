import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { addAttachment } from '@/server/accidents/attachments';
import { listReportAttachments } from '@/server/accidents/reportFiles';
import { loadMobileReport } from '@/server/accidents/mobile/access';
import { storeAccidentFile } from '@/server/accidents/mobile/files';
import { fail, mobileAccidentRoute, ok, rateLimited } from '@/server/accidents/mobile/http';
import { caseHeader } from '@/server/accidents/mobile/reads';
import { actorOf, clientIdSchema, readUploadForm, stampLabel, UPLOAD_CAP } from '@/server/accidents/mobile/routeParts';

/**
 * POST /api/mobile/accidents/[ref]/files — multipart { file, kind, clientFileId (uuid), lat?, lng?, accuracyM? }.
 *
 * Page-2 checklist files of a DRAFT statement (spec 2026-10-23 §3.5): damage
 * PHOTOs are stamped (server clock, GPS, plate, CCR); documents (IC / DL,
 * insurance cert, police report, company stamp, other) are re-encoded or must
 * be real PDFs. Stored in the refused accident bucket at an owner-scoped key
 * from clientFileId, so an offline replay returns the same attachment (200).
 */
const UPLOAD_LIMIT = { max: 120, windowMs: 15 * 60 * 1000 };
const KINDS = ['PHOTO', 'IC_DL', 'COMPANY_STAMP', 'INSURANCE_CERT', 'POLICE_REPORT', 'OTHER'] as const;
const IMAGE_OR_PDF = /^(image\/(jpeg|jpg|png|webp|heic|heif)|application\/pdf)$/;

const fieldsSchema = z.object({ kind: z.enum(KINDS), clientFileId: clientIdSchema });

export async function POST(request: NextRequest, { params }: { params: Promise<{ ref: string }> }) {
  return mobileAccidentRoute(request, 'upload', async (user) => {
    const limited = await rateLimited('upload', user.id, UPLOAD_LIMIT);
    if (limited) return limited;
    const upload = await readUploadForm(request, UPLOAD_CAP.file);
    if (upload instanceof Response) return upload;
    const fields = fieldsSchema.safeParse({ kind: upload.fields('kind'), clientFileId: upload.fields('clientFileId') });
    if (!fields.success) return fail(400, 'Invalid file fields', { code: 'INVALID' });
    const { kind, clientFileId } = fields.data;
    if (!IMAGE_OR_PDF.test(upload.mime) || (kind === 'PHOTO' && upload.mime === 'application/pdf')) {
      return fail(415, 'Use a photo (or a PDF for documents)', { code: 'UNSUPPORTED' });
    }

    const view = await loadMobileReport((await params).ref, user);
    const replay = (await listReportAttachments(view.id)).find((a) => a.url?.includes(`/${clientFileId}.`));
    if (replay) return ok({ id: replay.id, kind: replay.kind });
    if (view.status !== 'DRAFT') return fail(409, 'The statement is signed — files are locked', { code: 'NOT_DRAFT' });

    const { vehicleNo } = await caseHeader(view.caseId);
    const stored = await storeAccidentFile({
      reportId: view.id, ownerId: user.id, clientFileId, kind: kind === 'PHOTO' ? 'PHOTO' : 'DOCUMENT',
      bytes: upload.bytes, mime: upload.mime, plate: vehicleNo ?? '', inspector: stampLabel(user), gps: upload.gps,
    });
    const { id } = await addAttachment(view.caseId, {
      kind, reportId: view.id, url: stored.url, fileName: upload.fileName, contentType: stored.contentType,
    }, actorOf(user));
    return ok({ id, kind }, 201);
  }, 'report-create');
}
