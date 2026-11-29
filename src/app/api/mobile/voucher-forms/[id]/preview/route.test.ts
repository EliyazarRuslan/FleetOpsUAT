import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getVoucherFormWithOwner: vi.fn(),
  findTemplate: vi.fn(),
  checkRateLimit: vi.fn(),
  loadVoucherPdfConditions: vi.fn(),
  renderVoucherPdf: vi.fn(),
  jobPhotosFor: vi.fn(),
  jobDashboardPhotosFor: vi.fn(),
  verifyingSignatureLoader: vi.fn(),
  mismatches: vi.fn(),
  putUpload: vi.fn(),
  setInterimPdf: vi.fn(),
  finalizeVoucher: vi.fn(),
  attachVoucherPdfToJob: vi.fn(),
  callerJobAccess: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({ request: () => ({}) })) }));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.callerJobAccess }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.checkRateLimit }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  getVoucherFormWithOwner: m.getVoucherFormWithOwner,
  findTemplate: m.findTemplate,
  setInterimPdf: m.setInterimPdf,
  finalizeVoucher: m.finalizeVoucher,
}));
vi.mock('@/server/vehicleVoucherForms/jobLocation', () => ({ jobLocationFor: vi.fn(async () => 'Blk 1 Toa Payoh') }));
vi.mock('@/server/vehicleCondition/pdfConditions', () => ({ loadVoucherPdfConditions: m.loadVoucherPdfConditions }));
vi.mock('@/server/vehicleVoucherForms/pdf', () => ({
  renderVoucherPdf: m.renderVoucherPdf,
  DRAFT_WATERMARK: 'DRAFT — NOT SIGNED',
}));
vi.mock('@/server/vehicleVoucherForms/issue', () => ({
  jobPhotosFor: m.jobPhotosFor,
  jobDashboardPhotosFor: m.jobDashboardPhotosFor,
  SIGNATURE_MISMATCH_MESSAGE: 'A signature image no longer matches what was signed. Ask the office to review this voucher.',
}));
vi.mock('@/server/vehicleVoucherForms/signatureIntegrity', () => ({
  verifyingSignatureLoader: m.verifyingSignatureLoader,
  SIGNATURE_MISMATCH_CODE: 'SIGNATURE_MISMATCH',
}));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: vi.fn() }));
vi.mock('@/server/sharepoint/store', () => ({ putUpload: m.putUpload }));
vi.mock('@/server/vehicleVoucherForms/attach', () => ({ attachVoucherPdfToJob: m.attachVoucherPdfToJob }));

import { GET } from './route';

const TEMPLATE = { id: 'exchange-commercial', sections: [] };
const form = (over: Record<string, unknown> = {}) => ({
  createdByMobileUser: 'user-1',
  form: {
    id: 7, voucherNo: 'VF-000007', status: 'DRAFT', voucherType: 'exchange-commercial', jobId: 'job-1',
    signatures: [], ...over,
  },
});
const req = () => new NextRequest('http://x/api/mobile/voucher-forms/7/preview');
const params = (id = '7') => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'user-1' });
  m.getVoucherFormWithOwner.mockResolvedValue(form());
  m.findTemplate.mockReturnValue(TEMPLATE);
  m.checkRateLimit.mockResolvedValue({ allowed: true });
  m.loadVoucherPdfConditions.mockResolvedValue({ conditions: 'x' });
  m.jobPhotosFor.mockResolvedValue([{ url: '/uploads/a.jpg', caption: 'CUSTOMER VEHICLE 1' }]);
  m.jobDashboardPhotosFor.mockResolvedValue([{ url: '/uploads/dash.jpg', caption: 'REPLACEMENT VEHICLE DASHBOARD' }]);
  m.mismatches.mockReturnValue([]);
  m.verifyingSignatureLoader.mockReturnValue({ loader: vi.fn(), mismatches: m.mismatches });
  m.renderVoucherPdf.mockResolvedValue(Buffer.from('%PDF-1.7 draft'));
});

const optionsOfRender = () => m.renderVoucherPdf.mock.calls[0][5];

describe('GET /api/mobile/voucher-forms/[id]/preview', () => {
  it('renders a watermarked PDF for an unsigned draft', async () => {
    const res = await GET(req(), params());
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Content-Disposition')).toBe('inline; filename="VF-000007-draft.pdf"');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('%PDF-1.7 draft');
    expect(optionsOfRender()).toEqual({
      watermark: 'DRAFT — NOT SIGNED',
      labelledPhotos: [
        { url: '/uploads/dash.jpg', caption: 'REPLACEMENT VEHICLE DASHBOARD' },
        { url: '/uploads/a.jpg', caption: 'CUSTOMER VEHICLE 1' },
      ],
    });
    expect(optionsOfRender()).not.toHaveProperty('pendingSections');
  });

  it('prints every stage (no pending sections) even when one is signed', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(
      form({ signatures: [{ slotKey: 'open', signatureUrl: '/uploads/s.png', sha256: 'abc' }] }),
    );
    const res = await GET(req(), params());
    expect(res.status).toBe(200);
    expect(optionsOfRender().watermark).toBe('DRAFT — NOT SIGNED');
    expect(optionsOfRender().pendingSections).toBeUndefined();
  });

  it('stores nothing and attaches nothing', async () => {
    await GET(req(), params());
    expect(m.putUpload).not.toHaveBeenCalled();
    expect(m.setInterimPdf).not.toHaveBeenCalled();
    expect(m.finalizeVoucher).not.toHaveBeenCalled();
    expect(m.attachVoucherPdfToJob).not.toHaveBeenCalled();
  });

  it('401s without a session', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    expect((await GET(req(), params())).status).toBe(401);
  });

  it('400s a bad id', async () => {
    expect((await GET(req(), params('abc'))).status).toBe(400);
  });

  it("404s another CCR's voucher, before any status check", async () => {
    m.callerJobAccess.mockResolvedValue('NOT_ASSIGNED');
    m.getVoucherFormWithOwner.mockResolvedValue({ ...form({ status: 'SIGNED' }), createdByMobileUser: 'other' });
    expect((await GET(req(), params())).status).toBe(404);
    expect(m.renderVoucherPdf).not.toHaveBeenCalled();
  });

  it('404s a missing voucher', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(null);
    expect((await GET(req(), params())).status).toBe(404);
  });

  it.each(['SIGNED', 'VOID'])('409s VOUCHER_LOCKED for a %s voucher', async (status) => {
    m.getVoucherFormWithOwner.mockResolvedValue(form({ status }));
    const res = await GET(req(), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('VOUCHER_LOCKED');
    expect(m.renderVoucherPdf).not.toHaveBeenCalled();
  });

  it('409s FORM_RETIRED for an old-form voucher', async () => {
    m.findTemplate.mockReturnValue(null);
    const res = await GET(req(), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('FORM_RETIRED');
    expect(m.renderVoucherPdf).not.toHaveBeenCalled();
  });

  it('429s past the hourly limit, keyed per mobile user', async () => {
    m.checkRateLimit.mockResolvedValue({ allowed: false });
    const res = await GET(req(), params());
    expect(res.status).toBe(429);
    expect(m.checkRateLimit).toHaveBeenCalledWith('voucher-preview:user-1', { max: 30, windowMs: 60 * 60 * 1000 });
    expect(m.renderVoucherPdf).not.toHaveBeenCalled();
  });

  it('refuses with SIGNATURE_MISMATCH when a signature image changed', async () => {
    m.mismatches.mockReturnValue(['open']);
    const res = await GET(req(), params());
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe('SIGNATURE_MISMATCH');
    expect(body.slots).toEqual(['open']);
  });

  it('500s plainly when conditions fail to load, storing nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    m.loadVoucherPdfConditions.mockRejectedValue(new Error('db down\n    at stack'));
    const res = await GET(req(), params());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toMatch(/db down|stack/);
    expect(m.renderVoucherPdf).not.toHaveBeenCalled();
    expect(m.putUpload).not.toHaveBeenCalled();
  });
});
