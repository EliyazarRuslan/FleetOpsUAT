import type { NextRequest } from 'next/server';
import { removeAttachment } from '@/server/accidents/attachments';
import { incidentHeader } from '@/server/accidents/web/caseDetail';
import { caseAttachment } from '@/server/accidents/web/costLines';
import { assertServerId, fail, ok, staffAccidentRoute, staffActor } from '@/server/accidents/web/http';
import { serveStaffFile } from '@/server/accidents/web/nricGate';

/**
 * GET    /api/accidents/incidents/[id]/attachments/[attachmentId] — the file's bytes
 *        (private, no-store, nosniff). Any live attachment of the case, statement files included.
 * DELETE — remove a case-level file. A statement's file is 409 here: it is removed from its
 *          statement (accidents:report-create, draft only), never through edit-case.
 * Module view to read (NRIC documents: accidents:reveal-nric, audited); accidents:edit-case
 * to remove. Another case's id is 404.
 */
type Params = { params: Promise<{ id: string; attachmentId: string }> };

async function resolve(params: Params['params']) {
  const { id, attachmentId } = await params;
  assertServerId(id, attachmentId);
  await incidentHeader(id);
  return { caseId: id, file: await caseAttachment(id, attachmentId) };
}

export async function GET(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'case-attachment-get', null, async (user) => {
    const { caseId, file } = await resolve(params);
    // Statement files live in the statement's folder, case files in the case's.
    return serveStaffFile(user, caseId, file, file.reportId ?? caseId);
  });
}

export async function DELETE(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'case-attachment-remove', 'edit-case', async (user) => {
    const { file } = await resolve(params);
    if (file.reportId) return fail(409, 'This file belongs to a statement — remove it there while the statement is a draft', { code: 'STATEMENT_FILE' });
    await removeAttachment(file.id, staffActor(user));
    return ok({ id: file.id });
  });
}
