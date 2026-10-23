import type { NextRequest } from 'next/server';
import { isAccidentFileIn } from '@/lib/accidents/uploads';
import { removeAttachment } from '@/server/accidents/attachments';
import { getReportAttachment } from '@/server/accidents/reportFiles';
import { fileResponse } from '@/server/accidents/mobile/routeParts';
import { assertServerId, fail, ok, staffAccidentRoute, staffActor } from '@/server/accidents/web/http';
import { loadCaseStatement, requireDraft } from '@/server/accidents/web/statements';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';

/**
 * GET    /api/accidents/incidents/[id]/statements/[reportId]/files/[fileId] — the file (module view).
 * DELETE — remove it while the statement is a draft (accidents:report-create).
 */
type Params = { params: Promise<{ id: string; reportId: string; fileId: string }> };

async function resolve(params: Params['params']) {
  const { id, reportId, fileId } = await params;
  assertServerId(fileId);
  const { view } = await loadCaseStatement(id, reportId);
  return { view, file: await getReportAttachment(reportId, fileId) };
}

export async function GET(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'statement-file-get', null, async () => {
    const { view, file } = await resolve(params);
    if (!file || !isAccidentFileIn(file.url, view.id)) return fail(404, 'File not found');
    const bytes = await loadUploadBytes(file.url);
    if (!bytes) return fail(404, 'File not found on this server');
    return fileResponse(bytes, file.contentType ?? 'application/octet-stream', file.fileName ?? 'file');
  });
}

export async function DELETE(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'statement-file-remove', 'report-create', async (user) => {
    const { view, file } = await resolve(params);
    if (!file) return fail(404, 'File not found');
    requireDraft(view);
    await removeAttachment(file.id, staffActor(user));
    return ok({ id: file.id });
  });
}
