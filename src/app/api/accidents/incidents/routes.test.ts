import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  view: vi.fn(), action: vi.fn(), schema: vi.fn(), limit: vi.fn(),
  list: vi.fn(), exportRows: vi.fn(), createCase: vi.fn(), transition: vi.fn(), detail: vi.fn(), update: vi.fn(), header: vi.fn(),
  addCost: vi.fn(), updateCost: vi.fn(), deleteCost: vi.fn(), costOnCase: vi.fn(), caseAttachment: vi.fn(),
  addAttachment: vi.fn(), removeAttachment: vi.fn(), storeFile: vi.fn(), storeSig: vi.fn(), loadBytes: vi.fn(),
  getReport: vi.fn(), createDraft: vi.fn(), updateDraft: vi.fn(), listFiles: vi.fn(), getFile: vi.fn(), attachSketch: vi.fn(),
  sign: vi.fn(), voidIt: vi.fn(), reveal: vi.fn(), nricAccess: vi.fn(), ensurePdf: vi.fn(), readPdf: vi.fn(), maskedPdf: vi.fn(),
  mailer: vi.fn(), sendMail: vi.fn(),
}));

vi.mock('@/lib/db', async () => (await import('@/server/accidents/__fixtures__/fakeDb')).dbModule);
vi.mock('@/server/accessControl', () => ({ requireModuleView: m.view, requirePrincipalAction: m.action }));
vi.mock('@/server/accidents/schema', () => ({ hasAccidentManagementSchema: m.schema }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.limit }));
vi.mock('@/server/accidents/web/incidents', () => ({ listIncidents: m.list, exportIncidents: m.exportRows }));
vi.mock('@/server/accidents/cases', () => ({ createCase: m.createCase, transitionStatus: m.transition }));
vi.mock('@/server/accidents/web/caseDetail', () => ({ updateIncidentCase: m.update, incidentHeader: m.header }));
vi.mock('@/server/accidents/web/detail', async (orig) => ({
  ...(await orig<typeof import('@/server/accidents/web/detail')>()), incidentDetail: m.detail,
}));
vi.mock('@/server/accidents/costs', () => ({ addCost: m.addCost, updateCost: m.updateCost, deleteCost: m.deleteCost }));
vi.mock('@/server/accidents/web/costLines', () => ({ assertCostOnCase: m.costOnCase, caseAttachment: m.caseAttachment }));
vi.mock('@/server/accidents/attachments', () => ({ addAttachment: m.addAttachment, removeAttachment: m.removeAttachment }));
vi.mock('@/server/accidents/web/files', () => ({ storeStaffFile: m.storeFile, storeSignaturePng: m.storeSig }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: m.loadBytes }));
vi.mock('@/server/accidents/reports', () => ({ getReport: m.getReport, createDraft: m.createDraft, updateDraft: m.updateDraft }));
vi.mock('@/server/accidents/reportFiles', () => ({ listReportAttachments: m.listFiles, getReportAttachment: m.getFile, attachSketch: m.attachSketch }));
vi.mock('@/server/accidents/reportLifecycle', () => ({ signReport: m.sign, voidReport: m.voidIt, revealNric: m.reveal, recordNricAccess: m.nricAccess }));
vi.mock('@/server/accidents/statementPdf', () => ({ ensureStatementPdf: m.ensurePdf, readStatementPdf: m.readPdf, maskedStatementPdf: m.maskedPdf }));
vi.mock('@/lib/mailer', () => ({
  getMailerStatus: m.mailer, sendMail: m.sendMail, MAX_ATTACHMENT_BYTES: 10 * 1024 * 1024, MailAttachmentTooLarge: class extends Error {},
}));

import { AuthError } from '@/lib/auth';
import { AccidentError } from '@/server/accidents/errors';
import { GET as list, POST as createIncident } from './route';
import { GET as exportXlsx } from './export/route';
import { GET as detail, PATCH as edit } from './[id]/route';
import { POST as setStatus } from './[id]/status/route';
import { POST as addCostRoute } from './[id]/costs/route';
import { DELETE as removeCost, PATCH as editCost } from './[id]/costs/[costId]/route';
import { POST as uploadCaseFile } from './[id]/attachments/route';
import { DELETE as removeCaseFile, GET as getCaseFile } from './[id]/attachments/[attachmentId]/route';
import { POST as startStatement } from './[id]/statements/route';
import { GET as getStatement, PATCH as autosave } from './[id]/statements/[reportId]/route';
import { POST as sign } from './[id]/statements/[reportId]/sign/route';
import { POST as voidRoute } from './[id]/statements/[reportId]/void/route';
import { POST as revealRoute } from './[id]/statements/[reportId]/reveal/route';
import { GET as pdf } from './[id]/statements/[reportId]/pdf/route';
import { POST as email } from './[id]/statements/[reportId]/email/route';
import { DELETE as removeStatementFile, GET as getStatementFile } from './[id]/statements/[reportId]/files/[fileId]/route';

const STAFF = { userId: 7, email: 'cce@goldbellcorp.com', role: 'cce', branchId: null, fullName: 'Shirleen' };
const CASE = 'cmh2x9k0a1b2c3d4e5f6a7b8';
const REPORT = 'cmh2x9k0a1b2c3d4e5f6ffff';
const OTHER = 'cmh2x9k0a1b2c3d4e5f60000';
const HEADER = { incidentNo: 'ACC-2026-00001', vehicleNo: 'SBA1234A' };

const report = (over: Record<string, unknown> = {}) => ({
  id: REPORT, caseId: CASE, status: 'DRAFT', revision: 2, form: { driver: { name: 'Tan', nricMasked: 'S****567D', email: 'tan@example.com' } },
  signatures: null, pdfUrl: null, signedAt: null, voidedAt: null, voidReason: null, createdByUserId: 7, createdByMobileUserId: null,
  createdAt: new Date(0), updatedAt: new Date(0), ...over,
});

const base = 'http://x/api/accidents/incidents';
const req = (path: string, method = 'GET', body?: unknown) =>
  new NextRequest(`${base}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
/** A multipart request the way a browser sends it: serialised, with its Content-Length. */
const multipart = async (path: string, parts: Record<string, string | Blob>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(parts)) fd.append(k, v);
  const probe = new Request(`${base}${path}`, { method: 'POST', body: fd });
  const bytes = new Uint8Array(await probe.arrayBuffer());
  return new NextRequest(`${base}${path}`, {
    method: 'POST', body: bytes,
    headers: { 'content-type': probe.headers.get('content-type') ?? '', 'content-length': String(bytes.byteLength) },
  });
};
const c = (id = CASE) => ({ params: Promise.resolve({ id }) });
const r = (reportId = REPORT, id = CASE) => ({ params: Promise.resolve({ id, reportId }) });
const json = (res: Response) => res.json();
const lastAction = () => m.action.mock.calls.at(-1)?.[2];
/** Staff with every action except accidents:reveal-nric. */
const withoutReveal = () => m.action.mockImplementation(async (_u: unknown, _mod: string, action: string) => {
  if (action === 'reveal-nric') throw new AuthError('Insufficient permissions', 403);
  return STAFF;
});
const SIGNED_PDF = `/uploads/accident-reports/${CASE}/${REPORT}/x.pdf`;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
  m.view.mockResolvedValue(STAFF);
  m.action.mockResolvedValue(STAFF);
  m.schema.mockResolvedValue(true);
  m.limit.mockResolvedValue({ allowed: true, resetIn: 0 });
  m.header.mockResolvedValue(HEADER);
  m.getReport.mockResolvedValue(report());
  m.listFiles.mockResolvedValue([]);
});
afterEach(() => vi.unstubAllEnvs());

describe('gates', () => {
  it('flag off or schema missing: 404 and nothing read', async () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', 'false');
    expect((await list(req(''))).status).toBe(404);
    vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
    m.schema.mockResolvedValue(false);
    expect((await detail(req(`/${CASE}`), c())).status).toBe(404);
    expect(m.list).not.toHaveBeenCalled();
    expect(m.detail).not.toHaveBeenCalled();
  });

  it('no session 401, no module view 403, missing catalog action 403', async () => {
    m.view.mockRejectedValueOnce(new AuthError('Not authenticated', 401));
    expect((await list(req(''))).status).toBe(401);
    m.view.mockRejectedValueOnce(new AuthError('Insufficient permissions', 403));
    expect((await list(req(''))).status).toBe(403);
    m.action.mockRejectedValueOnce(new AuthError('Insufficient permissions', 403));
    expect((await setStatus(req(`/${CASE}/status`, 'POST', { to: 'TOWED' }), c())).status).toBe(403);
    expect(m.transition).not.toHaveBeenCalled();
  });

  it('each write asks for its own catalog action (legacy fallback = the seed grants)', async () => {
    await setStatus(req(`/${CASE}/status`, 'POST', { to: 'TOWED' }), c());
    expect(lastAction()).toBe('set-status');
    await addCostRoute(req(`/${CASE}/costs`, 'POST', {}), c());
    expect(lastAction()).toBe('edit-costs');
    await edit(req(`/${CASE}`, 'PATCH', { insurer: 'AIG' }), c());
    expect(lastAction()).toBe('edit-case');
    expect(m.action.mock.calls.at(-1)?.[3].legacyRoles).toEqual(['super_admin', 'cce', 'admin_team']);
    await uploadCaseFile(req(`/${CASE}/attachments`, 'POST', { kind: 'VIDEO_LINK', linkUrl: 'https://x.example.com/v' }), c());
    expect(lastAction()).toBe('edit-case');
    await voidRoute(req(`/${CASE}/statements/${REPORT}/void`, 'POST', { reason: 'dup' }), r());
    expect(lastAction()).toBe('report-void');
    await revealRoute(req(`/${CASE}/statements/${REPORT}/reveal`, 'POST', { target: { who: 'driver' }, reason: 'insurer' }), r());
    expect(lastAction()).toBe('reveal-nric');
    expect(m.action.mock.calls.at(-1)?.[3].legacyRoles).toEqual(['super_admin', 'cce', 'manager']);
    await email(req(`/${CASE}/statements/${REPORT}/email`, 'POST', { to: ['a@goldbellcorp.com'] }), r());
    expect(lastAction()).toBe('email-report');
    await startStatement(req(`/${CASE}/statements`, 'POST', {}), c());
    expect(lastAction()).toBe('report-create');
  });

  it('a malformed id is 404 before any read', async () => {
    expect((await detail(req('/x'), c('../etc'))).status).toBe(404);
    expect(m.detail).not.toHaveBeenCalled();
  });
});

describe('register', () => {
  it('lists with parsed filters; bad filters are 400', async () => {
    m.list.mockResolvedValue({ rows: [], total: 0, page: 2, pageSize: 25, counts: {} });
    const res = await list(req('?status=OPEN&severity=MAJOR&page=2&q=SBA'));
    expect(res.status).toBe(200);
    expect(m.list).toHaveBeenCalledWith({ status: 'OPEN', severity: 'MAJOR', page: 2, q: 'SBA' });
    expect((await list(req('?status=MAYBE'))).status).toBe(400);
  });

  it('export needs accidents:export', async () => {
    m.action.mockRejectedValueOnce(new AuthError('Insufficient permissions', 403));
    expect((await exportXlsx(req('/export'))).status).toBe(403);
    expect(m.exportRows).not.toHaveBeenCalled();
  });

  it('exports .xlsx, no-store', async () => {
    m.exportRows.mockResolvedValue([{ id: 'c1', incidentNo: 'ACC-2026-00001', vehicleNo: 'SBA1234A', status: 'TOWED', severity: null, daysDown: 2, claimStatus: null, insurer: null, workshop: null, accidentAt: null, updatedAt: new Date(0).toISOString() }]);
    const res = await exportXlsx(req('/export?status=TOWED'));
    expect(lastAction()).toBe('export');
    expect(res.headers.get('content-type')).toContain('spreadsheetml');
    expect(res.headers.get('cache-control')).toContain('no-store');
  });

  it('office create opens an incident case as the staff actor', async () => {
    m.createCase.mockResolvedValue({ id: CASE, incidentNo: 'ACC-2026-00002' });
    const res = await createIncident(req('', 'POST', { vehicleNo: 'sba 1234 a', severity: 'MINOR' }));
    expect(res.status).toBe(201);
    expect(m.createCase).toHaveBeenCalledWith(expect.objectContaining({ vehicleNo: 'SBA1234A', severity: 'MINOR' }), { userId: 7 });
    expect((await createIncident(req('', 'POST', { severity: 'MINOR' }))).status).toBe(400);
  });
});

describe('case drawer writes', () => {
  it('status: store errors map to their HTTP answer', async () => {
    m.transition.mockRejectedValue(new AccidentError('BAD_TRANSITION', 'Cannot move a case from TOWED to QC'));
    const res = await setStatus(req(`/${CASE}/status`, 'POST', { to: 'QC' }), c());
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe('BAD_TRANSITION');
  });

  it('edit passes the raw patch to the store (it validates) as the staff actor', async () => {
    m.update.mockResolvedValue(['insurer']);
    const res = await edit(req(`/${CASE}`, 'PATCH', { insurer: 'AIG' }), c());
    expect((await json(res)).data).toEqual({ id: CASE, changed: ['insurer'] });
    expect(m.update).toHaveBeenCalledWith(CASE, { insurer: 'AIG' }, { userId: 7 });
  });

  it('a cost line from another case is 404 and untouched', async () => {
    m.costOnCase.mockRejectedValue(new AccidentError('NOT_FOUND', 'Cost line not found'));
    const p = { params: Promise.resolve({ id: CASE, costId: OTHER }) };
    expect((await editCost(req('', 'PATCH', { amount: '1' }), p)).status).toBe(404);
    expect((await removeCost(req('', 'DELETE'), p)).status).toBe(404);
    expect(m.updateCost).not.toHaveBeenCalled();
    expect(m.deleteCost).not.toHaveBeenCalled();
  });

  it('case files: kind checked, stored in the accident bucket, served no-store', async () => {
    expect((await uploadCaseFile(await multipart(`/${CASE}/attachments`, { kind: 'SELFIE', file: new File(['x'], 'a.jpg', { type: 'image/jpeg' }) }), c())).status).toBe(400);
    m.storeFile.mockResolvedValue({ url: '/uploads/accident-reports/c1/u7/f.jpg', contentType: 'image/jpeg' });
    m.addAttachment.mockResolvedValue({ id: OTHER });
    const res = await uploadCaseFile(await multipart(`/${CASE}/attachments`, { kind: 'POLICE_REPORT', file: new File(['x'], 'r.jpg', { type: 'image/jpeg' }) }), c());
    expect(res.status).toBe(201);
    expect(m.storeFile).toHaveBeenCalledWith(expect.objectContaining({ scopeId: CASE, userId: 7, kind: 'DOCUMENT', plate: 'SBA1234A' }));

    m.caseAttachment.mockResolvedValue({ id: OTHER, reportId: null, url: `/uploads/accident-reports/${CASE}/u7/f.jpg`, contentType: 'image/jpeg', fileName: 'r.jpg' });
    m.loadBytes.mockResolvedValue(Buffer.from('jpg'));
    const file = await getCaseFile(req(''), { params: Promise.resolve({ id: CASE, attachmentId: OTHER }) });
    expect(file.headers.get('cache-control')).toBe('private, no-store');
    expect(file.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it("a case file whose url points outside the case's (or its statement's) folder is 404, unread", async () => {
    m.caseAttachment.mockResolvedValue({ id: OTHER, reportId: null, url: `/uploads/accident-reports/${OTHER}/u7/f.jpg`, contentType: 'image/jpeg', fileName: 'r.jpg' });
    const res = await getCaseFile(req(''), { params: Promise.resolve({ id: CASE, attachmentId: OTHER }) });
    expect(res.status).toBe(404);
    expect(m.loadBytes).not.toHaveBeenCalled();
  });
});

describe('statements', () => {
  it('a statement of another case is 404', async () => {
    m.getReport.mockResolvedValue(report({ caseId: OTHER }));
    expect((await getStatement(req(''), r())).status).toBe(404);
    expect((await pdf(req(''), r())).status).toBe(404);
  });

  it('office draft starts on the case with its plate pinned; autosave keeps the plate too', async () => {
    m.createDraft.mockResolvedValue({ id: REPORT, caseId: CASE, incidentNo: HEADER.incidentNo, created: true });
    await startStatement(req(`/${CASE}/statements`, 'POST', { form: { accident: { vehicleNo: 'SZZ9Z', location: 'PIE' } } }), c());
    expect(m.createDraft).toHaveBeenCalledWith(
      { caseId: CASE, form: { accident: { vehicleNo: 'SBA1234A', location: 'PIE' } } }, { userId: 7 }, { origin: { kind: 'STANDALONE' } },
    );
    m.updateDraft.mockResolvedValue({ revision: 3 });
    const res = await autosave(req('', 'PATCH', { form: { accident: { vehicleNo: 'X' } }, expectedRevision: 2 }), r());
    expect((await json(res)).data).toEqual({ id: REPORT, revision: 3 });
    expect(m.updateDraft).toHaveBeenCalledWith(REPORT, { form: { accident: { vehicleNo: 'SBA1234A' } }, expectedRevision: 2 });
  });

  it('GET returns masks only', async () => {
    const res = await getStatement(req(''), r());
    const body = await json(res);
    expect(body.data.form.driver).toEqual({ name: 'Tan', nricMasked: 'S****567D', email: 'tan@example.com' });
    expect(body.data.startedBy).toBe('OFFICE');
    expect(JSON.stringify(body)).not.toMatch(/S\d{7}[A-Z]/);
  });

  it('sign stores the pad PNGs, signs with the staff witness, then makes the PDF', async () => {
    m.storeSig.mockResolvedValueOnce({ url: '/uploads/accident-reports/r/u7/d.png', sha256: 'a'.repeat(64) });
    m.sign.mockResolvedValue({ signedAt: '2026-10-23T01:00:00.000Z' });
    m.ensurePdf.mockRejectedValue(new Error('disk full'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await sign(await multipart('', { driver: new Blob([new Uint8Array([0x89, 0x50])], { type: 'image/png' }) }), r());
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({ pdfReady: false });
    expect(m.sign).toHaveBeenCalledWith(REPORT, {
      driver: { url: '/uploads/accident-reports/r/u7/d.png', sha256: 'a'.repeat(64) }, witness: { name: 'Shirleen' },
    }, { userId: 7 });
    err.mockRestore();
  });

  it('sign needs the driver signature and a draft', async () => {
    expect((await sign(await multipart('', {}), r())).status).toBe(400);
    m.getReport.mockResolvedValue(report({ status: 'SIGNED' }));
    expect((await sign(await multipart('', { driver: new Blob(['x']) }), r())).status).toBe(409);
    expect(m.sign).not.toHaveBeenCalled();
  });

  it('reveal answers the clear NRIC once, no-store; rate-limited', async () => {
    m.reveal.mockResolvedValue('S1234567D');
    const res = await revealRoute(req('', 'POST', { target: { who: 'driver' }, reason: 'Insurer asked' }), r());
    expect((await json(res)).data).toEqual({ nric: 'S1234567D' });
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(m.reveal).toHaveBeenCalledWith(REPORT, { target: { who: 'driver' }, reason: 'Insurer asked' }, { userId: 7 });
    m.limit.mockResolvedValue({ allowed: false, resetIn: 5000 });
    const limited = await revealRoute(req('', 'POST', { target: { who: 'driver' }, reason: 'again' }), r());
    expect(limited.status).toBe(429);
    expect(limited.headers.get('cache-control')).toContain('no-store');
  });

  it('reveal needs a reason', async () => {
    expect((await revealRoute(req('', 'POST', { target: { who: 'driver' } }), r())).status).toBe(400);
    expect(m.reveal).not.toHaveBeenCalled();
  });

  it('email: a MASKED copy by default, to the driver or company addresses only', async () => {
    m.getReport.mockResolvedValue(report({ status: 'SIGNED', pdfUrl: SIGNED_PDF }));
    m.mailer.mockReturnValue({ enabled: true });
    expect((await email(req('', 'POST', { to: ['someone@gmail.com'] }), r())).status).toBe(400);
    m.maskedPdf.mockResolvedValue(Buffer.from('%PDF-masked'));
    m.sendMail.mockResolvedValue({ accepted: ['tan@example.com'], rejected: [] });
    const good = await email(req('', 'POST', { to: ['tan@example.com'] }), r());
    expect(good.status).toBe(200);
    expect(m.sendMail.mock.calls[0][0].attachments[0].content).toEqual(Buffer.from('%PDF-masked'));
    expect(m.readPdf).not.toHaveBeenCalled();
    expect(m.nricAccess).not.toHaveBeenCalled();
  });

  it('email FULL: needs reveal-nric, company domains only (never the driver), audited before it is sent', async () => {
    m.getReport.mockResolvedValue(report({ status: 'SIGNED', pdfUrl: SIGNED_PDF }));
    m.mailer.mockReturnValue({ enabled: true });
    withoutReveal();
    expect((await email(req('', 'POST', { to: ['ops@goldbellcorp.com'], variant: 'FULL' }), r())).status).toBe(403);
    m.action.mockResolvedValue(STAFF);
    expect((await email(req('', 'POST', { to: ['tan@example.com'], variant: 'FULL' }), r())).status).toBe(400);
    m.readPdf.mockResolvedValue(Buffer.from('%PDF-full'));
    m.sendMail.mockResolvedValue({ accepted: ['ops@goldbellcorp.com'], rejected: [] });
    const res = await email(req('', 'POST', { to: ['ops@goldbellcorp.com'], variant: 'FULL' }), r());
    expect(res.status).toBe(200);
    expect(m.nricAccess).toHaveBeenCalledWith(CASE, 'PDF_EMAIL_FULL', expect.stringContaining('ops@goldbellcorp.com'), { userId: 7 });
    expect(m.nricAccess.mock.invocationCallOrder[0]).toBeLessThan(m.sendMail.mock.invocationCallOrder[0]);
  });

  it('pdf: the MASKED copy for anyone with module view; nothing audited', async () => {
    expect((await pdf(req(''), r())).status).toBe(404);
    withoutReveal();
    m.getReport.mockResolvedValue(report({ status: 'SIGNED', pdfUrl: SIGNED_PDF }));
    m.maskedPdf.mockResolvedValue(Buffer.from('%PDF-masked'));
    const res = await pdf(req(''), r());
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('%PDF-masked');
    expect(m.readPdf).not.toHaveBeenCalled();
    expect(m.nricAccess).not.toHaveBeenCalled();
  });

  it('pdf ?variant=full: reveal-nric only, rate-limited like reveal, every fetch audited', async () => {
    m.getReport.mockResolvedValue(report({ status: 'SIGNED', pdfUrl: SIGNED_PDF }));
    withoutReveal();
    expect((await pdf(req('?variant=full'), r())).status).toBe(403);
    expect(m.readPdf).not.toHaveBeenCalled();
    m.action.mockResolvedValue(STAFF);
    m.readPdf.mockResolvedValue(Buffer.from('%PDF-full'));
    const res = await pdf(req('?variant=full'), r());
    expect(res.status).toBe(200);
    expect(m.nricAccess).toHaveBeenCalledWith(CASE, 'PDF_FULL', expect.any(String), { userId: 7 });
    expect(m.limit.mock.calls.at(-1)?.[0]).toBe('web-accident-reveal:7');
    m.nricAccess.mockRejectedValueOnce(new Error('audit down'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await pdf(req('?variant=full'), r())).status).toBe(500);
    err.mockRestore();
    m.limit.mockResolvedValue({ allowed: false, resetIn: 5000 });
    expect((await pdf(req('?variant=full'), r())).status).toBe(429);
  });

  it('NRIC documents (IC / DL, police report, insurance cert, stamp) need reveal-nric and are audited; photos are not', async () => {
    m.getFile.mockResolvedValue({ id: OTHER, kind: 'IC_DL', url: `/uploads/accident-reports/${REPORT}/u7/ic.jpg`, contentType: 'image/jpeg', fileName: 'ic.jpg' });
    m.loadBytes.mockResolvedValue(Buffer.from('jpg'));
    const fp = { params: Promise.resolve({ id: CASE, reportId: REPORT, fileId: OTHER }) };
    withoutReveal();
    expect((await getStatementFile(req(''), fp)).status).toBe(403);
    expect(m.loadBytes).not.toHaveBeenCalled();
    m.action.mockResolvedValue(STAFF);
    expect((await getStatementFile(req(''), fp)).status).toBe(200);
    expect(m.nricAccess).toHaveBeenCalledWith(CASE, 'FILE:IC_DL', 'ic.jpg', { userId: 7 });

    m.nricAccess.mockClear();
    withoutReveal();
    m.getFile.mockResolvedValue({ id: OTHER, kind: 'PHOTO', url: `/uploads/accident-reports/${REPORT}/u7/p.jpg`, contentType: 'image/jpeg', fileName: 'p.jpg' });
    expect((await getStatementFile(req(''), fp)).status).toBe(200);
    expect(m.nricAccess).not.toHaveBeenCalled();

    m.caseAttachment.mockResolvedValue({ id: OTHER, reportId: null, kind: 'POLICE_REPORT', url: `/uploads/accident-reports/${CASE}/u7/pr.pdf`, contentType: 'application/pdf', fileName: 'pr.pdf' });
    expect((await getCaseFile(req(''), { params: Promise.resolve({ id: CASE, attachmentId: OTHER }) })).status).toBe(403);
  });
});

describe('upload size is checked from Content-Length before the body is read (M5)', () => {
  it('a case file or office sign over its cap is 413 and nothing is stored', async () => {
    const big = (path: string) => new NextRequest(`${base}${path}`, {
      method: 'POST', body: 'x', headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(50 * 1024 * 1024) },
    });
    expect((await uploadCaseFile(big(`/${CASE}/attachments`), c())).status).toBe(413);
    expect((await sign(big(''), r())).status).toBe(413);
    expect(m.storeFile).not.toHaveBeenCalled();
    expect(m.storeSig).not.toHaveBeenCalled();
  });
});

describe('file removal follows the statement lock (L3)', () => {
  it("a statement's file cannot be removed through the case route (edit-case); case files can", async () => {
    const at = { params: Promise.resolve({ id: CASE, attachmentId: OTHER }) };
    m.caseAttachment.mockResolvedValue({ id: OTHER, reportId: REPORT, kind: 'PHOTO', url: null });
    const res = await removeCaseFile(req('', 'DELETE'), at);
    expect(res.status).toBe(409);
    expect(m.removeAttachment).not.toHaveBeenCalled();
    m.caseAttachment.mockResolvedValue({ id: OTHER, reportId: null, kind: 'PHOTO', url: null });
    expect((await removeCaseFile(req('', 'DELETE'), at)).status).toBe(200);
    expect(lastAction()).toBe('edit-case');
  });

  it('statement files: report-create, and only while the statement is a draft', async () => {
    const fp = { params: Promise.resolve({ id: CASE, reportId: REPORT, fileId: OTHER }) };
    m.getFile.mockResolvedValue({ id: OTHER, kind: 'PHOTO', url: null });
    m.getReport.mockResolvedValue(report({ status: 'VOID' }));
    expect((await removeStatementFile(req('', 'DELETE'), fp)).status).toBe(409);
    m.getReport.mockResolvedValue(report());
    expect((await removeStatementFile(req('', 'DELETE'), fp)).status).toBe(200);
    expect(lastAction()).toBe('report-create');
  });
});
