import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { httpsUrl } from '@/lib/accidents/sasFields';
import { addAttachment } from '@/server/accidents/attachments';
import { readUploadForm, UPLOAD_CAP } from '@/server/accidents/mobile/routeParts';
import { incidentHeader } from '@/server/accidents/web/caseDetail';
import { storeStaffFile } from '@/server/accidents/web/files';
import { assertServerId, fail, jsonBody, ok, staffAccidentRoute, staffActor, staffRateLimited } from '@/server/accidents/web/http';

/**
 * POST /api/accidents/incidents/[id]/attachments — a case-level checklist file:
 *   multipart { file, kind } (PHOTO stamped; IC_DL / INSURANCE_CERT / POLICE_REPORT /
 *   COMPANY_STAMP / OTHER as image or PDF), or JSON { kind: 'VIDEO_LINK', linkUrl } (https).
 * Stored in the refused accident bucket; read back only through ./[attachmentId].
 * Needs accidents:edit-case. 60 uploads / 15 min.
 */
const FILE_KINDS = ['PHOTO', 'IC_DL', 'COMPANY_STAMP', 'INSURANCE_CERT', 'POLICE_REPORT', 'OTHER'] as const;
const IMAGE_OR_PDF = /^(image\/(jpeg|jpg|png|webp|heic|heif)|application\/pdf)$/;
const UPLOAD_LIMIT = { max: 60, windowMs: 15 * 60 * 1000 };
const linkSchema = z.strictObject({ kind: z.literal('VIDEO_LINK'), linkUrl: httpsUrl });

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return staffAccidentRoute(request, 'case-attachment', 'edit-case', async (user) => {
    const { id } = await params;
    assertServerId(id);
    const limited = await staffRateLimited('upload', user.userId, UPLOAD_LIMIT);
    if (limited) return limited;
    const header = await incidentHeader(id);
    if (!(request.headers.get('content-type') ?? '').startsWith('multipart/')) {
      const link = linkSchema.safeParse(await jsonBody(request));
      if (!link.success) return fail(400, 'Give an https link to the video', { code: 'INVALID' });
      return ok(await addAttachment(id, link.data, staffActor(user)), 201);
    }
    const upload = await readUploadForm(request, UPLOAD_CAP.file);
    if (upload instanceof Response) return upload;
    const kind = z.enum(FILE_KINDS).safeParse(upload.fields('kind'));
    if (!kind.success) return fail(400, 'Pick what the file is', { code: 'INVALID' });
    if (!IMAGE_OR_PDF.test(upload.mime) || (kind.data === 'PHOTO' && upload.mime === 'application/pdf')) {
      return fail(415, 'Use a photo (or a PDF for documents)', { code: 'UNSUPPORTED' });
    }
    const stored = await storeStaffFile({
      scopeId: id, userId: user.userId, kind: kind.data === 'PHOTO' ? 'PHOTO' : 'DOCUMENT', bytes: upload.bytes,
      mime: upload.mime, plate: header.vehicleNo, inspector: user.fullName || user.email,
    });
    const out = await addAttachment(id, { kind: kind.data, url: stored.url, fileName: upload.fileName, contentType: stored.contentType }, staffActor(user));
    return ok(out, 201);
  });
}
