import type { NextRequest } from 'next/server';
import { isAccidentFileIn } from '@/lib/accidents/uploads';
import { NRIC_DOCUMENT_KINDS } from '@/lib/accidents/vocabulary';
import { removeAttachment } from '@/server/accidents/attachments';
import { getReportAttachment } from '@/server/accidents/reportFiles';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';
import { loadMobileReport } from '@/server/accidents/mobile/access';
import { fail, mobileAccidentRoute, ok } from '@/server/accidents/mobile/http';
import { actorOf, fileResponse } from '@/server/accidents/mobile/routeParts';

/**
 * GET    /api/mobile/accidents/[ref]/files/[fileId] — the file's bytes (thumbnails), access-checked.
 *        NRIC documents (IC / DL, police report, insurance cert, stamp) only while the statement is a draft.
 * DELETE /api/mobile/accidents/[ref]/files/[fileId] — remove it while the statement is a draft.
 */
type Params = { params: Promise<{ ref: string; fileId: string }> };

async function attachmentOf(request: NextRequest, params: Params['params'], user: Parameters<typeof loadMobileReport>[1]) {
  const { ref, fileId } = await params;
  const view = await loadMobileReport(ref, user);
  return { view, file: /^[A-Za-z0-9_-]{1,100}$/.test(fileId) ? await getReportAttachment(view.id, fileId) : null };
}

export async function GET(request: NextRequest, { params }: Params) {
  return mobileAccidentRoute(request, 'file', async (user) => {
    const { view, file } = await attachmentOf(request, params, user);
    if (!file || !isAccidentFileIn(file.url, view.id)) return fail(404, 'File not found');
    if (NRIC_DOCUMENT_KINDS.has(file.kind) && view.status !== 'DRAFT') return fail(404, 'File not found');
    const bytes = await loadUploadBytes(file.url);
    if (!bytes) return fail(404, 'File not found on this server');
    return fileResponse(bytes, file.contentType ?? 'application/octet-stream', file.fileName ?? 'file');
  });
}

export async function DELETE(request: NextRequest, { params }: Params) {
  return mobileAccidentRoute(request, 'file-remove', async (user) => {
    const { view, file } = await attachmentOf(request, params, user);
    if (!file) return fail(404, 'File not found');
    if (view.status !== 'DRAFT') return fail(409, 'The statement is signed — files are locked', { code: 'NOT_DRAFT' });
    await removeAttachment(file.id, actorOf(user));
    return ok({ id: file.id });
  }, 'report-create');
}
