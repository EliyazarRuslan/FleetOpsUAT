import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(), schema: vi.fn(), limit: vi.fn(), can: vi.fn(),
  createDraft: vi.fn(), updateDraft: vi.fn(), getReport: vi.fn(), findByClient: vi.fn(),
  jobAccess: vi.fn(), resolveOrigin: vi.fn(), caseHeader: vi.fn(), listMine: vi.fn(),
  listAttachments: vi.fn(), attachSketch: vi.fn(), getAttachment: vi.fn(), addAttachment: vi.fn(), removeAttachment: vi.fn(),
  signReport: vi.fn(), voidReport: vi.fn(), sigBytes: vi.fn(), store: vi.fn(), loadBytes: vi.fn(),
  ensurePdf: vi.fn(), readPdf: vi.fn(), maskedPdf: vi.fn(), sendMail: vi.fn(), mailer: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.user }));
vi.mock('@/lib/db', async () => (await import('@/server/accidents/__fixtures__/fakeDb')).dbModule);
vi.mock('@/server/accidents/schema', () => ({ hasAccidentManagementSchema: m.schema }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.limit }));
vi.mock('@/server/accessControl', () => ({ canPerformAction: m.can }));
vi.mock('@/server/accidents/reports', () => ({
  createDraft: m.createDraft, updateDraft: m.updateDraft, getReport: m.getReport, findReportIdByClientId: m.findByClient,
}));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.jobAccess }));
vi.mock('@/server/accidents/mobile/origin', async (orig) => ({
  ...(await orig<typeof import('@/server/accidents/mobile/origin')>()), resolveCreateOrigin: m.resolveOrigin,
}));
vi.mock('@/server/accidents/mobile/reads', () => ({ caseHeader: m.caseHeader, listMyStatements: m.listMine }));
vi.mock('@/server/accidents/reportFiles', () => ({
  listReportAttachments: m.listAttachments, attachSketch: m.attachSketch, getReportAttachment: m.getAttachment,
}));
vi.mock('@/server/accidents/attachments', () => ({ addAttachment: m.addAttachment, removeAttachment: m.removeAttachment }));
vi.mock('@/server/accidents/reportLifecycle', () => ({ signReport: m.signReport, voidReport: m.voidReport }));
vi.mock('@/server/vehicleVoucherForms/signatureFile', async (orig) => ({
  ...(await orig<typeof import('@/server/vehicleVoucherForms/signatureFile')>()), storedSignatureBytes: m.sigBytes,
}));
vi.mock('@/server/accidents/mobile/files', () => ({ storeAccidentFile: m.store }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: m.loadBytes }));
vi.mock('@/server/accidents/statementPdf', () => ({ ensureStatementPdf: m.ensurePdf, readStatementPdf: m.readPdf, maskedStatementPdf: m.maskedPdf }));
vi.mock('@/lib/mailer', () => ({
  getMailerStatus: m.mailer, sendMail: m.sendMail, MAX_ATTACHMENT_BYTES: 10 * 1024 * 1024, MailAttachmentTooLarge: class extends Error {},
}));

import { AccidentError } from '@/server/accidents/errors';
import { GET as list, POST as create } from './route';
import { GET as getOne, PATCH as autosave } from './[ref]/route';
import { POST as voidIt } from './[ref]/void/route';
import { POST as upload } from './[ref]/files/route';
import { DELETE as removeFile, GET as getFile } from './[ref]/files/[fileId]/route';
import { GET as getSketch, POST as sketch } from './[ref]/sketch/route';
import { POST as sign } from './[ref]/sign/route';
import { GET as getPdf, POST as makePdf } from './[ref]/pdf/route';
import { POST as email } from './[ref]/email/route';

const ME = { id: 'mu-1', email: 'ahmad@x.com', fullName: 'Ahmad', role: 'ccr' };
const ID = 'cmh2x9k0a1b2c3d4e5f6a7b8';
const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const UUID2 = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const HEADER = { incidentNo: 'ACC-2026-00001', vehicleNo: 'SBA1234A' };

const view = (over: Record<string, unknown> = {}) => ({
  id: ID, caseId: 'a1', status: 'DRAFT', revision: 3, form: { driver: { name: 'Tan', nricMasked: 'S****567D', email: 'driver@example.com' } },
  signatures: null, pdfUrl: null, signedAt: over.status && over.status !== 'DRAFT' ? new Date() : null, voidedAt: null, voidReason: null,
  createdByUserId: null, createdByMobileUserId: 'mu-1', createdAt: new Date(0), updatedAt: new Date(0), ...over,
});

const url = (path: string) => `http://x/api/mobile/accidents${path}`;
const json = (path: string, method: string, body?: unknown) =>
  new NextRequest(url(path), { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
/** A multipart request the way a browser sends it: serialised, with its Content-Length. */
const multipart = async (path: string, fields: Record<string, string>, file?: File) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file) fd.append('file', file);
  const probe = new Request(url(path), { method: 'POST', body: fd });
  const bytes = new Uint8Array(await probe.arrayBuffer());
  return new NextRequest(url(path), {
    method: 'POST', body: bytes,
    headers: { 'content-type': probe.headers.get('content-type') ?? '', 'content-length': String(bytes.byteLength) },
  });
};
const p = (ref = ID) => ({ params: Promise.resolve({ ref }) });
const pf = (fileId: string) => ({ params: Promise.resolve({ ref: ID, fileId }) });
const body = async (res: Response) => res.json();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
  m.user.mockResolvedValue(ME);
  m.schema.mockResolvedValue(true);
  m.limit.mockResolvedValue({ allowed: true, resetIn: 0 });
  m.can.mockResolvedValue(true);
  m.getReport.mockResolvedValue(view());
  m.caseHeader.mockResolvedValue(HEADER);
  m.listAttachments.mockResolvedValue([]);
  m.jobAccess.mockResolvedValue('OK');
});
afterEach(() => vi.unstubAllEnvs());

describe('flag + auth', () => {
  it('flag off: every route is 404; no session: 401', async () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', 'false');
    expect((await list(json('', 'GET'))).status).toBe(404);
    expect((await getOne(json(`/${ID}`, 'GET'), p())).status).toBe(404);
    vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
    m.user.mockResolvedValue(null);
    expect((await sign(json(`/${ID}/sign`, 'POST', {}), p())).status).toBe(401);
    expect(m.getReport).not.toHaveBeenCalled();
  });
});

describe('POST /api/mobile/accidents', () => {
  const ok = { clientReportId: UUID, origin: { jobId: 'job-1' }, form: { accident: { vehicleNo: 'SZZ9999Z', location: 'PIE' } } };

  it('creates from the server-resolved origin; the plate is pinned to the origin record', async () => {
    m.resolveOrigin.mockResolvedValue({ origin: { kind: 'JOB', id: 'job-1' }, vehicleNo: 'SBA1234A' });
    m.createDraft.mockResolvedValue({ id: ID, caseId: 'a1', incidentNo: 'ACC-2026-00001', created: true });
    const res = await create(json('', 'POST', ok));
    expect(res.status).toBe(201);
    expect((await body(res)).data).toMatchObject({ id: ID, ref: `cr-${UUID}` });
    const [input, actor, opts] = m.createDraft.mock.calls[0];
    expect(input).toMatchObject({ vehicleNo: 'SBA1234A', clientReportId: UUID, form: { accident: { vehicleNo: 'SBA1234A', location: 'PIE' } } });
    expect(actor).toEqual({ mobileUserId: 'mu-1' });
    expect(opts).toEqual({ origin: { kind: 'JOB', id: 'job-1' } });
  });

  it('a replay answers 200 with the same statement', async () => {
    m.resolveOrigin.mockResolvedValue({ origin: { kind: 'STANDALONE' }, vehicleNo: 'SBA1234A' });
    m.createDraft.mockResolvedValue({ id: ID, caseId: 'a1', created: false });
    expect((await create(json('', 'POST', ok))).status).toBe(200);
  });

  it('403 without report-create, 400 without a valid client id, 429 over the limit', async () => {
    m.can.mockResolvedValue(false);
    expect((await create(json('', 'POST', ok))).status).toBe(403);
    m.can.mockResolvedValue(true);
    expect((await create(json('', 'POST', { ...ok, clientReportId: 'x' }))).status).toBe(400);
    m.limit.mockResolvedValue({ allowed: false, resetIn: 1000 });
    expect((await create(json('', 'POST', ok))).status).toBe(429);
    expect(m.createDraft).not.toHaveBeenCalled();
  });

  it('someone else’s job reads as 404', async () => {
    m.resolveOrigin.mockRejectedValue(new AccidentError('NOT_FOUND', 'Job not found'));
    expect((await create(json('', 'POST', ok))).status).toBe(404);
  });
});

describe('GET / PATCH /api/mobile/accidents/[ref]', () => {
  it('returns the masked DTO, without any stored file url', async () => {
    m.getReport.mockResolvedValue(view({ form: { driver: { nricMasked: 'S****567D' }, sketch: { url: '/uploads/accident-reports/r/s.png', mode: 'DRAWN' } } }));
    const res = await getOne(json(`/${ID}`, 'GET'), p());
    const dto = (await body(res)).data;
    expect(dto).toMatchObject({ incidentNo: 'ACC-2026-00001', hasSketch: true, mine: true });
    expect(JSON.stringify(dto)).not.toContain('/uploads/');
  });

  it('someone else’s standalone statement is 404', async () => {
    m.getReport.mockResolvedValue(view({ createdByMobileUserId: 'mu-2', form: { origin: { kind: 'STANDALONE' } } }));
    expect((await getOne(json(`/${ID}`, 'GET'), p())).status).toBe(404);
  });

  it('an unsynced client ref is 404; a synced one resolves for its creator only', async () => {
    m.findByClient.mockResolvedValue(null);
    expect((await getOne(json(`/cr-${UUID}`, 'GET'), p(`cr-${UUID}`))).status).toBe(404);
    m.findByClient.mockResolvedValue(ID);
    expect((await getOne(json(`/cr-${UUID}`, 'GET'), p(`cr-${UUID}`))).status).toBe(200);
    expect(m.findByClient).toHaveBeenCalledWith('mu-1', UUID);
  });

  it('autosave pins the plate and passes the revision through', async () => {
    m.updateDraft.mockResolvedValue({ revision: 4 });
    const res = await autosave(json(`/${ID}`, 'PATCH', { form: { accident: { vehicleNo: 'SZZ1Z' } }, expectedRevision: 3 }), p());
    expect((await body(res)).data).toEqual({ id: ID, revision: 4 });
    expect(m.updateDraft).toHaveBeenCalledWith(ID, { form: { accident: { vehicleNo: 'SBA1234A' } }, expectedRevision: 3 });
  });

  it('passes the client edit stamp through; an older queued copy is acknowledged as ignored', async () => {
    m.updateDraft.mockResolvedValue({ revision: 7, ignored: true });
    const res = await autosave(json(`/${ID}`, 'PATCH', { form: {}, clientSeq: 1700000000000 }), p());
    expect((await body(res)).data).toEqual({ id: ID, revision: 7, ignored: true });
    expect(m.updateDraft.mock.calls[0][1]).toMatchObject({ clientSeq: 1700000000000 });
  });

  it('a stale revision is 409 CONFLICT', async () => {
    m.updateDraft.mockRejectedValue(new AccidentError('CONFLICT', 'The statement changed elsewhere — reload it'));
    const res = await autosave(json(`/${ID}`, 'PATCH', { form: {} }), p());
    expect(res.status).toBe(409);
    expect((await body(res)).code).toBe('CONFLICT');
  });
});

describe('void', () => {
  it('creator, draft only', async () => {
    expect((await voidIt(json(`/${ID}/void`, 'POST', { reason: 'Duplicate' }), p())).status).toBe(200);
    expect(m.voidReport).toHaveBeenCalledWith(ID, { reason: 'Duplicate' }, { mobileUserId: 'mu-1' });
    m.getReport.mockResolvedValue(view({ status: 'SIGNED' }));
    expect((await voidIt(json(`/${ID}/void`, 'POST', { reason: 'x' }), p())).status).toBe(409);
    m.getReport.mockResolvedValue(view({ createdByMobileUserId: 'mu-2', form: { origin: { kind: 'JOB', id: 'j1' } } }));
    expect((await voidIt(json(`/${ID}/void`, 'POST', { reason: 'x' }), p())).status).toBe(403);
  });
});

describe('files', () => {
  const photo = () => new File([new Uint8Array([1, 2, 3])], 'p.jpg', { type: 'image/jpeg' });

  it('stores a stamped photo and records the attachment', async () => {
    m.store.mockResolvedValue({ url: `/uploads/accident-reports/${ID}/mu-1/${UUID}.jpg`, contentType: 'image/jpeg', extension: 'jpg' });
    m.addAttachment.mockResolvedValue({ id: 'x1' });
    const res = await upload(await multipart(`/${ID}/files`, { kind: 'PHOTO', clientFileId: UUID, lat: '1.3', lng: '103.8' }, photo()), p());
    expect(res.status).toBe(201);
    expect(m.store.mock.calls[0][0]).toMatchObject({ reportId: ID, ownerId: 'mu-1', clientFileId: UUID, kind: 'PHOTO', plate: 'SBA1234A', inspector: 'Ahmad (CCR)' });
    expect(m.addAttachment.mock.calls[0][1]).toMatchObject({ kind: 'PHOTO', reportId: ID, contentType: 'image/jpeg' });
  });

  it('a replayed clientFileId returns the existing attachment without storing again', async () => {
    m.listAttachments.mockResolvedValue([{ id: 'x1', kind: 'IC_DL', url: `/uploads/accident-reports/${ID}/mu-1/${UUID}.jpg` }]);
    const res = await upload(await multipart(`/${ID}/files`, { kind: 'IC_DL', clientFileId: UUID }, photo()), p());
    expect(res.status).toBe(200);
    expect(m.store).not.toHaveBeenCalled();
  });

  it('refuses a video, a PDF as a damage photo, and a signed statement', async () => {
    const video = new File([new Uint8Array([1])], 'v.mp4', { type: 'video/mp4' });
    expect((await upload(await multipart(`/${ID}/files`, { kind: 'OTHER', clientFileId: UUID }, video), p())).status).toBe(415);
    const pdf = new File([new Uint8Array([1])], 'x.pdf', { type: 'application/pdf' });
    expect((await upload(await multipart(`/${ID}/files`, { kind: 'PHOTO', clientFileId: UUID }, pdf), p())).status).toBe(415);
    m.getReport.mockResolvedValue(view({ status: 'SIGNED' }));
    expect((await upload(await multipart(`/${ID}/files`, { kind: 'PHOTO', clientFileId: UUID2 }, photo()), p())).status).toBe(409);
  });

  it('GET streams only this statement’s file, no-store; DELETE only on a draft', async () => {
    m.getAttachment.mockResolvedValue({ id: 'x1', url: `/uploads/accident-reports/${ID}/mu-1/${UUID}.jpg`, contentType: 'image/jpeg', fileName: 'p.jpg' });
    m.loadBytes.mockResolvedValue(Buffer.from([9]));
    const res = await getFile(json(`/${ID}/files/x1`, 'GET'), pf('x1'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(m.getAttachment).toHaveBeenCalledWith(ID, 'x1');
    expect((await removeFile(json(`/${ID}/files/x1`, 'DELETE'), pf('x1'))).status).toBe(200);
    m.getReport.mockResolvedValue(view({ status: 'SIGNED' }));
    expect((await removeFile(json(`/${ID}/files/x1`, 'DELETE'), pf('x1'))).status).toBe(409);
    m.getAttachment.mockResolvedValue(null);
    expect((await getFile(json(`/${ID}/files/zz`, 'GET'), pf('zz'))).status).toBe(404);
  });
});

describe('sketch', () => {
  it('stores the drawing and points the statement at it', async () => {
    m.store.mockResolvedValue({ url: `/uploads/accident-reports/${ID}/mu-1/${UUID}.png`, contentType: 'image/png', extension: 'png' });
    m.attachSketch.mockResolvedValue({ revision: 5 });
    const png = new File([new Uint8Array([137, 80])], 's.png', { type: 'image/png' });
    const res = await sketch(await multipart(`/${ID}/sketch`, { mode: 'DRAWN', clientFileId: UUID }, png), p());
    expect((await body(res)).data).toEqual({ id: ID, revision: 5 });
    expect(m.attachSketch).toHaveBeenCalledWith(ID, { url: `/uploads/accident-reports/${ID}/mu-1/${UUID}.png`, mode: 'DRAWN' });
  });
});

describe('sign', () => {
  const SIGN = { driver: { clientPhotoId: UUID }, policyholder: { clientPhotoId: UUID2 } };

  it('derives the urls from the caller’s keys, hashes the stored bytes, witness = signed-in CCR', async () => {
    m.sigBytes.mockResolvedValue(Buffer.from('png'));
    m.signReport.mockResolvedValue({ signedAt: '2026-10-23T01:00:00.000Z' });
    const res = await sign(json(`/${ID}/sign`, 'POST', SIGN), p());
    expect(res.status).toBe(200);
    const [id, input] = m.signReport.mock.calls[0];
    expect(id).toBe(ID);
    expect(input.driver.url).toBe(`/uploads/breakdown-photos/unlinked/mu-1/${UUID}.png`);
    expect(input.driver.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(input.policyholder.url).toContain(UUID2);
    expect(input.witness).toEqual({ name: 'Ahmad' });
  });

  it('409 SIGNATURE_PENDING until the PNG has landed (retryable for the queue)', async () => {
    m.sigBytes.mockResolvedValue(null);
    const res = await sign(json(`/${ID}/sign`, 'POST', SIGN), p());
    expect(res.status).toBe(409);
    expect((await body(res)).code).toBe('SIGNATURE_PENDING');
    expect(m.signReport).not.toHaveBeenCalled();
  });

  it('a replay of the same signing is 200; an incomplete statement is 400 with issues', async () => {
    m.getReport.mockResolvedValue(view({ status: 'SIGNED', signatures: { formSha256: 'f', entries: [{ role: 'DRIVER', url: `/uploads/breakdown-photos/unlinked/mu-1/${UUID}.png`, signedAt: 'x' }] } }));
    expect((await sign(json(`/${ID}/sign`, 'POST', SIGN), p())).status).toBe(200);
    expect(m.signReport).not.toHaveBeenCalled();
    m.getReport.mockResolvedValue(view());
    m.sigBytes.mockResolvedValue(Buffer.from('png'));
    m.signReport.mockRejectedValue(new AccidentError('INVALID', 'The statement is incomplete', [{ path: 'driver.nric', message: 'Enter a valid NRIC / FIN' }]));
    const bad = await sign(json(`/${ID}/sign`, 'POST', SIGN), p());
    expect(bad.status).toBe(400);
    expect((await body(bad)).issues).toEqual([{ path: 'driver.nric', message: 'Enter a valid NRIC / FIN' }]);
  });

  it('a client-sent url is not accepted', async () => {
    expect((await sign(json(`/${ID}/sign`, 'POST', { driver: { url: '/uploads/x.png', sha256: 'a' } }), p())).status).toBe(400);
  });
});

describe('pdf + email', () => {
  it('generate waits for the sign (retryable), then is idempotent', async () => {
    const pending = await makePdf(json(`/${ID}/pdf`, 'POST'), p());
    expect((await body(pending)).code).toBe('SIGNATURE_PENDING');
    m.getReport.mockResolvedValue(view({ status: 'SIGNED' }));
    expect((await makePdf(json(`/${ID}/pdf`, 'POST'), p())).status).toBe(200);
    expect(m.ensurePdf).toHaveBeenCalledWith(ID, HEADER);
    m.getReport.mockResolvedValue(view({ status: 'SIGNED', pdfUrl: '/uploads/accident-reports/a1/r/x.pdf' }));
    m.ensurePdf.mockClear();
    await makePdf(json(`/${ID}/pdf`, 'POST'), p());
    expect(m.ensurePdf).not.toHaveBeenCalled();
  });

  it('GET streams the MASKED PDF inline with no-store — the phone never gets the full-NRIC copy', async () => {
    m.getReport.mockResolvedValue(view({ status: 'SIGNED', pdfUrl: '/uploads/accident-reports/a1/r/x.pdf' }));
    m.maskedPdf.mockResolvedValue(Buffer.from('%PDF-masked'));
    const res = await getPdf(json(`/${ID}/pdf`, 'GET'), p());
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Content-Disposition')).toContain('ACC-2026-00001.pdf');
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('%PDF-masked');
    expect(m.readPdf).not.toHaveBeenCalled();
    m.getReport.mockResolvedValue(view({ status: 'DRAFT' }));
    expect((await getPdf(json(`/${ID}/pdf`, 'GET'), p())).status).toBe(404);
  });

  it('email: the masked copy, to the driver or company addresses only, signed statements only', async () => {
    m.mailer.mockReturnValue({ enabled: true });
    m.sendMail.mockResolvedValue({ accepted: ['driver@example.com'], rejected: [] });
    m.maskedPdf.mockResolvedValue(Buffer.from('%PDF-masked'));
    expect((await email(json(`/${ID}/email`, 'POST', { to: ['driver@example.com'] }), p())).status).toBe(409);
    m.getReport.mockResolvedValue(view({ status: 'SIGNED', pdfUrl: '/uploads/accident-reports/a1/r/x.pdf' }));
    expect((await email(json(`/${ID}/email`, 'POST', { to: ['someone@gmail.com'] }), p())).status).toBe(400);
    const res = await email(json(`/${ID}/email`, 'POST', { to: ['Driver@Example.com'] }), p());
    expect(res.status).toBe(200);
    expect(m.sendMail.mock.calls[0][0].to).toEqual(['driver@example.com']);
    expect(m.sendMail.mock.calls[0][0].attachments[0].content).toEqual(Buffer.from('%PDF-masked'));
    expect(m.readPdf).not.toHaveBeenCalled();
  });

  it('email: a full-NRIC copy is never sent from the phone', async () => {
    m.mailer.mockReturnValue({ enabled: true });
    m.getReport.mockResolvedValue(view({ status: 'SIGNED', pdfUrl: '/uploads/accident-reports/a1/r/x.pdf' }));
    expect((await email(json(`/${ID}/email`, 'POST', { to: ['ops@goldbellcorp.com'], variant: 'FULL' }), p())).status).toBe(403);
    expect(m.sendMail).not.toHaveBeenCalled();
  });
});

describe('NRIC documents on the phone', () => {
  it('an IC / DL (or other NRIC document) is readable only while the statement is a draft', async () => {
    m.getAttachment.mockResolvedValue({ id: 'x1', kind: 'IC_DL', url: `/uploads/accident-reports/${ID}/mu-1/ic.jpg`, contentType: 'image/jpeg', fileName: 'ic.jpg' });
    m.loadBytes.mockResolvedValue(Buffer.from('jpg'));
    expect((await getFile(json(`/${ID}/files/x1`, 'GET'), pf('x1'))).status).toBe(200);
    m.getReport.mockResolvedValue(view({ status: 'SIGNED', signedAt: new Date() }));
    expect((await getFile(json(`/${ID}/files/x1`, 'GET'), pf('x1'))).status).toBe(404);
  });
});

describe('reads stay inside the statement folder (H1)', () => {
  it("a sketch or file url pointing at another report's folder is 404 and never read", async () => {
    m.getReport.mockResolvedValue(view({ form: { sketch: { mode: 'PHOTO', url: '/uploads/accident-reports/cother000001/mu-1/ic.jpg' } } }));
    expect((await getSketch(json(`/${ID}/sketch`, 'GET'), p())).status).toBe(404);
    m.getAttachment.mockResolvedValue({ id: 'x1', kind: 'PHOTO', url: '/uploads/accident-reports/cother000001/mu-1/p.jpg', contentType: 'image/jpeg', fileName: 'p.jpg' });
    expect((await getFile(json(`/${ID}/files/x1`, 'GET'), pf('x1'))).status).toBe(404);
    expect(m.loadBytes).not.toHaveBeenCalled();
  });

  it('a file in its own folder is served', async () => {
    m.getAttachment.mockResolvedValue({ id: 'x1', kind: 'PHOTO', url: `/uploads/accident-reports/${ID}/mu-1/p.jpg`, contentType: 'image/jpeg', fileName: 'p.jpg' });
    m.loadBytes.mockResolvedValue(Buffer.from('jpg'));
    expect((await getFile(json(`/${ID}/files/x1`, 'GET'), pf('x1'))).status).toBe(200);
  });
});

describe('catalog actions on every mobile write (M1)', () => {
  const photo = () => new File([new Uint8Array([1, 2, 3])], 'p.jpg', { type: 'image/jpeg' });

  it('autosave, files, file removal, sketch, sign, PDF, email and void need accidents:report-create', async () => {
    m.can.mockResolvedValue(false);
    const calls: Array<[string, Promise<Response>]> = [
      ['autosave', autosave(json(`/${ID}`, 'PATCH', { form: {} }), p())],
      ['upload', upload(await multipart(`/${ID}/files`, { kind: 'PHOTO', clientFileId: UUID }, photo()), p())],
      ['remove', removeFile(json(`/${ID}/files/x1`, 'DELETE'), pf('x1'))],
      ['sketch', sketch(await multipart(`/${ID}/sketch`, { mode: 'DRAWN', clientFileId: UUID }, photo()), p())],
      ['sign', sign(json(`/${ID}/sign`, 'POST', { driver: { clientPhotoId: UUID } }), p())],
      ['pdf', makePdf(json(`/${ID}/pdf`, 'POST'), p())],
      ['email', email(json(`/${ID}/email`, 'POST', { to: ['driver@example.com'] }), p())],
      ['void', voidIt(json(`/${ID}/void`, 'POST', { reason: 'Duplicate' }), p())],
    ];
    for (const [name, res] of calls) expect([name, (await res).status]).toEqual([name, 403]);
    expect(m.can.mock.calls.every((c) => c[1] === 'accidents' && c[2] === 'report-create')).toBe(true);
    for (const fn of [m.updateDraft, m.store, m.removeAttachment, m.attachSketch, m.signReport, m.ensurePdf, m.sendMail, m.voidReport]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it('reads stay ownership-only (no catalog action)', async () => {
    m.can.mockResolvedValue(false);
    expect((await getOne(json(`/${ID}`, 'GET'), p())).status).not.toBe(403);
  });
});

describe('upload size is checked from Content-Length before the body is read (M5)', () => {
  it('a statement file or sketch over its cap is 413 and nothing is stored', async () => {
    const big = (path: string) => new NextRequest(url(path), {
      method: 'POST', body: 'x', headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(50 * 1024 * 1024) },
    });
    expect((await upload(big(`/${ID}/files`), p())).status).toBe(413);
    expect((await sketch(big(`/${ID}/sketch`), p())).status).toBe(413);
    expect(m.store).not.toHaveBeenCalled();
  });
});
