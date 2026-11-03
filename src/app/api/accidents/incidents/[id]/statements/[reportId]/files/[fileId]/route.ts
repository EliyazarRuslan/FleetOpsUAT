import type { NextRequest } from 'next/server';
import { removeAttachment } from '@/server/accidents/attachments';
import { getReportAttachment } from '@/server/accidents/reportFiles';
import { assertServerId, fail, ok, staffAccidentRoute, staffActor } from '@/server/accidents/web/http';
import { serveStaffFile } from '@/server/accidents/web/nricGate';
import { loadCaseStatement, requireDraft } from '@/server/accidents/web/statements';

/**
 * GET    /api/accidents/incidents/[id]/statements/[reportId]/files/[fileId] — the file (module view;
 *        NRIC documents need accidents:reveal-nric and are audited — see serveStaffFile).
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
  return staffAccidentRoute(request, 'statement-file-get', null, async (user) => {
    const { view, file } = await resolve(params);
    if (!file) return fail(404, 'File not found');
    return serveStaffFile(user, view.caseId, file, view.id);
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
