import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { isAccidentFileIn } from '@/lib/accidents/uploads';
import { attachSketch } from '@/server/accidents/reportFiles';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';
import { loadMobileReport } from '@/server/accidents/mobile/access';
import { storeAccidentFile } from '@/server/accidents/mobile/files';
import { fail, mobileAccidentRoute, ok, rateLimited } from '@/server/accidents/mobile/http';
import { caseHeader } from '@/server/accidents/mobile/reads';
import { clientIdSchema, fileResponse, readUploadForm, stampLabel, UPLOAD_CAP } from '@/server/accidents/mobile/routeParts';

/**
 * POST /api/mobile/accidents/[ref]/sketch — multipart { file, mode: DRAWN | PHOTO, clientFileId }.
 * The grid drawing (PNG) or a photo of a paper sketch; the statement's sketch
 * points at it (autosaves never touch the file). GET returns the sketch image.
 */
const SKETCH_LIMIT = { max: 60, windowMs: 15 * 60 * 1000 };
const fieldsSchema = z.object({ mode: z.enum(['DRAWN', 'PHOTO']), clientFileId: clientIdSchema });
type Params = { params: Promise<{ ref: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return mobileAccidentRoute(request, 'sketch', async (user) => {
    const limited = await rateLimited('sketch', user.id, SKETCH_LIMIT);
    if (limited) return limited;
    const upload = await readUploadForm(request, UPLOAD_CAP.file);
    if (upload instanceof Response) return upload;
    const fields = fieldsSchema.safeParse({ mode: upload.fields('mode'), clientFileId: upload.fields('clientFileId') });
    if (!fields.success) return fail(400, 'Invalid sketch fields', { code: 'INVALID' });
    if (!upload.mime.startsWith('image/')) return fail(415, 'The sketch must be an image', { code: 'UNSUPPORTED' });
    const view = await loadMobileReport((await params).ref, user);
    if (view.status !== 'DRAFT') {
      // A replay of the sketch the statement was signed with is a success; anything else is locked.
      if (view.form.sketch?.url?.includes(`/${fields.data.clientFileId}.`)) return ok({ id: view.id, revision: view.revision });
      return fail(409, 'The statement is signed — the sketch is locked', { code: 'NOT_DRAFT' });
    }
    const { vehicleNo } = await caseHeader(view.caseId);
    const stored = await storeAccidentFile({
      reportId: view.id, ownerId: user.id, clientFileId: fields.data.clientFileId, kind: 'SKETCH',
      bytes: upload.bytes, mime: upload.mime, plate: vehicleNo ?? '', inspector: stampLabel(user), gps: null,
    });
    const out = await attachSketch(view.id, { url: stored.url, mode: fields.data.mode });
    return ok({ id: view.id, revision: out.revision });
  }, 'report-create');
}

export async function GET(request: NextRequest, { params }: Params) {
  return mobileAccidentRoute(request, 'sketch-get', async (user) => {
    const view = await loadMobileReport((await params).ref, user);
    const url = view.form.sketch?.url;
    if (!isAccidentFileIn(url, view.id)) return fail(404, 'No sketch yet');
    const bytes = await loadUploadBytes(url);
    if (!bytes) return fail(404, 'Sketch not found on this server');
    return fileResponse(bytes, url.endsWith('.png') ? 'image/png' : 'image/jpeg', 'sketch');
  });
}
