import type { NextRequest } from 'next/server';
import { isAccidentFileIn } from '@/lib/accidents/uploads';
import { removeAttachment } from '@/server/accidents/attachments';
import { fileResponse } from '@/server/accidents/mobile/routeParts';
import { incidentHeader } from '@/server/accidents/web/caseDetail';
import { caseAttachment } from '@/server/accidents/web/costLines';
import { assertServerId, fail, ok, staffAccidentRoute, staffActor } from '@/server/accidents/web/http';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';

/**
 * GET    /api/accidents/incidents/[id]/attachments/[attachmentId] — the file's bytes
 *        (private, no-store, nosniff). Any live attachment of the case, statement files included.
 * DELETE — remove a case-level file (statement files follow their statement's lock).
 * Module view to read; accidents:edit-case to remove. Another case's id is 404.
 */
type Params = { params: Promise<{ id: string; attachmentId: string }> };

async function resolve(params: Params['params']) {
  const { id, attachmentId } = await params;
  assertServerId(id, attachmentId);
  await incidentHeader(id);
  return { caseId: id, file: await caseAttachment(id, attachmentId) };
}

export async function GET(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'case-attachment-get', null, async () => {
    const { caseId, file } = await resolve(params);
    // Statement files live in the statement's folder, case files in the case's.
    if (!isAccidentFileIn(file.url, file.reportId ?? caseId)) return fail(404, 'File not found');
    const bytes = await loadUploadBytes(file.url);
    if (!bytes) return fail(404, 'File not found on this server');
    return fileResponse(bytes, file.contentType ?? 'application/octet-stream', file.fileName ?? 'file');
  });
}

export async function DELETE(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'case-attachment-remove', 'edit-case', async (user) => {
    const { file } = await resolve(params);
    await removeAttachment(file.id, staffActor(user));
    return ok({ id: file.id });
  });
}
