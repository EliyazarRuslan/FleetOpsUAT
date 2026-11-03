import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { isAccidentFileIn } from '@/lib/accidents/uploads';
import { attachSketch } from '@/server/accidents/reportFiles';
import { fileResponse, readUploadForm, UPLOAD_CAP } from '@/server/accidents/mobile/routeParts';
import { storeStaffFile } from '@/server/accidents/web/files';
import { fail, ok, staffAccidentRoute, staffRateLimited } from '@/server/accidents/web/http';
import { loadCaseStatement, requireDraft } from '@/server/accidents/web/statements';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';

/**
 * GET  /api/accidents/incidents/[id]/statements/[reportId]/sketch — the sketch image (module view).
 * POST — multipart { file, mode: DRAWN | PHOTO }: the grid drawing (PNG) or a
 *        photo of a paper sketch, for a draft. Needs accidents:report-create; 60 / 15 min.
 */
type Params = { params: Promise<{ id: string; reportId: string }> };
const SKETCH_LIMIT = { max: 60, windowMs: 15 * 60 * 1000 };
const modeSchema = z.enum(['DRAWN', 'PHOTO']);

export async function POST(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'statement-sketch', 'report-create', async (user) => {
    const { id, reportId } = await params;
    const { header, view } = await loadCaseStatement(id, reportId);
    requireDraft(view);
    const limited = await staffRateLimited('sketch', user.userId, SKETCH_LIMIT);
    if (limited) return limited;
    const upload = await readUploadForm(request, UPLOAD_CAP.file);
    if (upload instanceof Response) return upload;
    const mode = modeSchema.safeParse(upload.fields('mode'));
    if (!mode.success) return fail(400, 'Say whether the sketch was drawn or photographed', { code: 'INVALID' });
    if (!upload.mime.startsWith('image/')) return fail(415, 'The sketch must be an image', { code: 'UNSUPPORTED' });
    const stored = await storeStaffFile({
      scopeId: reportId, userId: user.userId, kind: 'SKETCH', bytes: upload.bytes, mime: upload.mime,
      plate: header.vehicleNo, inspector: user.fullName || user.email,
    });
    const out = await attachSketch(reportId, { url: stored.url, mode: mode.data });
    return ok({ id: reportId, revision: out.revision });
  });
}

export async function GET(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'statement-sketch-get', null, async () => {
    const { id, reportId } = await params;
    const { view } = await loadCaseStatement(id, reportId);
    const url = view.form.sketch?.url;
    if (!isAccidentFileIn(url, view.id)) return fail(404, 'No sketch yet');
    const bytes = await loadUploadBytes(url);
    if (!bytes) return fail(404, 'Sketch not found on this server');
    return fileResponse(bytes, url.endsWith('.png') ? 'image/png' : 'image/jpeg', 'sketch');
  });
}
