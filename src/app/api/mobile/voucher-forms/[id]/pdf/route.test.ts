import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getVoucherFormWithOwner: vi.fn(),
  resolveServedBytes: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({
  getMobileUserFromRequest: m.getMobileUserFromRequest,
}));
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  getVoucherFormWithOwner: m.getVoucherFormWithOwner,
}));
vi.mock('@/server/sharepoint/serve', () => ({
  resolveServedBytes: m.resolveServedBytes,
}));

import { GET } from './route';

const PDF_URL = '/uploads/voucher-forms/7/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pdf';

const signedForm = (over: Record<string, unknown> = {}) => ({
  createdByMobileUser: 'user-1',
  form: {
    id: 7,
    voucherNo: 'VF-000007',
    status: 'SIGNED',
    pdfUrl: PDF_URL,
    ...over,
  },
});

const req = () => new NextRequest('http://x/api/mobile/voucher-forms/7/pdf');
const params = { params: Promise.resolve({ id: '7' }) };

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'user-1' });
});

describe('GET /api/mobile/voucher-forms/[id]/pdf', () => {
  it('401s without a mobile session', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    const res = await GET(req(), params);
    expect(res.status).toBe(401);
  });

  it("404s another CCR's voucher", async () => {
    m.getVoucherFormWithOwner.mockResolvedValue({
      ...signedForm(),
      createdByMobileUser: 'someone-else',
    });
    const res = await GET(req(), params);
    expect(res.status).toBe(404);
  });

  it('serves the interim PDF of a DRAFT that has one (a signed stage)', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(signedForm({ status: 'DRAFT' }));
    m.resolveServedBytes.mockResolvedValue({ buffer: Buffer.from('%PDF-1.7 interim') });
    const res = await GET(req(), params);
    expect(res.status).toBe(200);
    expect(m.resolveServedBytes).toHaveBeenCalledWith({ appUrl: PDF_URL });
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('%PDF-1.7 interim');
  });

  it("404s another CCR's DRAFT with an interim PDF", async () => {
    m.getVoucherFormWithOwner.mockResolvedValue({ ...signedForm({ status: 'DRAFT' }), createdByMobileUser: 'someone-else' });
    const res = await GET(req(), params);
    expect(res.status).toBe(404);
    expect(m.resolveServedBytes).not.toHaveBeenCalled();
  });

  it('404s a VOID voucher even with a stored PDF', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(signedForm({ status: 'VOID' }));
    const res = await GET(req(), params);
    expect(res.status).toBe(404);
    expect(m.resolveServedBytes).not.toHaveBeenCalled();
  });

  it('404s a DRAFT with no PDF', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(signedForm({ status: 'DRAFT', pdfUrl: null }));
    const res = await GET(req(), params);
    expect(res.status).toBe(404);
  });

  it('rejects a pdf_url outside the server-issued shape', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(
      signedForm({ pdfUrl: '/uploads/voucher-forms/7/../../secret.pdf' }),
    );
    const res = await GET(req(), params);
    expect(res.status).toBe(404);
    expect(m.resolveServedBytes).not.toHaveBeenCalled();
  });

  it("rejects a pdf_url pointing at another voucher's folder", async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(
      signedForm({ pdfUrl: '/uploads/voucher-forms/8/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pdf' }),
    );
    const res = await GET(req(), params);
    expect(res.status).toBe(404);
    expect(m.resolveServedBytes).not.toHaveBeenCalled();
  });

  it('404s when the file is on another environment (shared DB, per-host disk)', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(signedForm());
    m.resolveServedBytes.mockResolvedValue(null);
    const res = await GET(req(), params);
    expect(res.status).toBe(404);
  });

  it('streams the PDF with application/pdf inline headers', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(signedForm());
    m.resolveServedBytes.mockResolvedValue({ buffer: Buffer.from('%PDF-1.7 fake') });
    const res = await GET(req(), params);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Content-Disposition')).toBe('inline; filename="VF-000007.pdf"');
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('%PDF-1.7 fake');
  });
});

describe('GET pdf — a voucher signed on an old form', () => {
  it('serves its stored file as before', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(signedForm({ voucherType: 'ccr-st-rental-commercial' }));
    m.resolveServedBytes.mockResolvedValue({ buffer: Buffer.from('%PDF-1.4 old') });
    const res = await GET(req(), params);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('%PDF-1.4 old');
  });
});
