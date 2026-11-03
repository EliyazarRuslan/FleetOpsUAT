import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { addAttachment } from '@/server/accidents/attachments';
import { readUploadForm, UPLOAD_CAP } from '@/server/accidents/mobile/routeParts';
import { storeStaffFile } from '@/server/accidents/web/files';
import { fail, ok, staffAccidentRoute, staffActor, staffRateLimited } from '@/server/accidents/web/http';
import { loadCaseStatement, requireDraft } from '@/server/accidents/web/statements';

/**
 * POST /api/accidents/incidents/[id]/statements/[reportId]/files — multipart { file, kind }:
 * page-2 checklist files of a draft statement (PHOTO stamped; documents
 * re-encoded or real PDFs). Needs accidents:report-create; 120 / 15 min.
 */
const UPLOAD_LIMIT = { max: 120, windowMs: 15 * 60 * 1000 };
const KINDS = ['PHOTO', 'IC_DL', 'COMPANY_STAMP', 'INSURANCE_CERT', 'POLICE_REPORT', 'OTHER'] as const;
const IMAGE_OR_PDF = /^(image\/(jpeg|jpg|png|webp|heic|heif)|application\/pdf)$/;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; reportId: string }> }) {
  return staffAccidentRoute(request, 'statement-file', 'report-create', async (user) => {
    const { id, reportId } = await params;
    const { header, view } = await loadCaseStatement(id, reportId);
    requireDraft(view);
    const limited = await staffRateLimited('upload', user.userId, UPLOAD_LIMIT);
    if (limited) return limited;
    const upload = await readUploadForm(request, UPLOAD_CAP.file);
    if (upload instanceof Response) return upload;
    const kind = z.enum(KINDS).safeParse(upload.fields('kind'));
    if (!kind.success) return fail(400, 'Pick what the file is', { code: 'INVALID' });
    if (!IMAGE_OR_PDF.test(upload.mime) || (kind.data === 'PHOTO' && upload.mime === 'application/pdf')) {
      return fail(415, 'Use a photo (or a PDF for documents)', { code: 'UNSUPPORTED' });
    }
    const stored = await storeStaffFile({
      scopeId: reportId, userId: user.userId, kind: kind.data === 'PHOTO' ? 'PHOTO' : 'DOCUMENT', bytes: upload.bytes,
      mime: upload.mime, plate: header.vehicleNo, inspector: user.fullName || user.email,
    });
    const out = await addAttachment(id, {
      kind: kind.data, reportId, url: stored.url, fileName: upload.fileName, contentType: stored.contentType,
    }, staffActor(user));
    return ok({ id: out.id, kind: kind.data }, 201);
  });
}
