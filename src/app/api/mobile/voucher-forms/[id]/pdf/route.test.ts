import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getVoucherFormWithOwner: vi.fn(),
  resolveServedBytes: vi.fn(),
  photoSources: vi.fn(),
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
vi.mock('@/server/detailingPhotos', () => ({ getDetailingJobPhotoSources: m.photoSources }));
vi.mock('@/server/vehicleReadings/store', () => ({ listReadings: vi.fn(async () => []) }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})) }));

import { GET } from './route';
import { issueFileName, PDF_OUT_OF_DATE } from '@/server/vehicleVoucherForms/pdfUrl';
import { voucherPhotoKey } from '@/server/vehicleVoucherForms/jobPhotos';

const NO_PHOTOS = { photoUrls: [], checklist: { front: [], back: [], obu: [], replacement: [] }, visitPhotos: [] };
/** A draft's interim PDF url: its signatures plus the photos it printed (none unless given). */
const interimUrl = (sigs: Parameters<typeof issueFileName>[1], photoKey = voucherPhotoKey([])) =>
  `/uploads/voucher-forms/7/${issueFileName(7, sigs, { photoKey })}`;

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
  m.photoSources.mockResolvedValue(NO_PHOTOS);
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

describe('GET pdf?current=1 — the share path refuses a PDF behind its signatures', () => {
  const sigs = [
    { slotKey: 'open-hirer', name: 'Lim', url: '/uploads/a.png', signedAt: '2026-11-17T02:00:00Z' },
    { slotKey: 'close-hirer', name: 'Lim', url: '/uploads/b.png', signedAt: '2026-11-20T06:00:00Z' },
  ];
  const openOnlyUrl = interimUrl(sigs.slice(0, 1));
  const currentUrl = interimUrl(sigs);
  const at = (query: string) => new NextRequest(`http://x/api/mobile/voucher-forms/7/pdf${query}`);
  const draft = (pdfUrl: string) => signedForm({ status: 'DRAFT', signatures: sigs, pdfUrl });
  const draftOnJob = (pdfUrl: string) => signedForm({ status: 'DRAFT', signatures: sigs, pdfUrl, jobId: 'job-1' });

  it('serves a DRAFT whose PDF was issued for exactly its signatures, never from a cache', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(draft(currentUrl));
    m.resolveServedBytes.mockResolvedValue({ buffer: Buffer.from('%PDF-1.7 both') });
    const res = await GET(at('?current=1'), params);
    expect(res.status).toBe(200);
    expect(m.resolveServedBytes).toHaveBeenCalledWith({ appUrl: currentUrl });
    expect(res.headers.get('Cache-Control')).toMatch(/\bno-store\b/);
  });

  it('409 PDF_OUT_OF_DATE (the send route’s words) for a DRAFT whose PDF is behind — nothing read from storage', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(draft(openOnlyUrl));
    const res = await GET(at('?current=1'), params);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ success: false, code: 'PDF_OUT_OF_DATE', error: PDF_OUT_OF_DATE.message });
    expect(m.resolveServedBytes).not.toHaveBeenCalled();
  });

  it('a SIGNED voucher’s final PDF is always current', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(signedForm({ signatures: sigs }));
    m.resolveServedBytes.mockResolvedValue({ buffer: Buffer.from('%PDF-1.7 final') });
    expect((await GET(at('?current=1'), params)).status).toBe(200);
  });

  it('without the param the stored PDF is served as is (the CCR’s own View PDF), never cached while DRAFT', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(draft(openOnlyUrl));
    m.resolveServedBytes.mockResolvedValue({ buffer: Buffer.from('%PDF-1.7 open') });
    const res = await GET(at(''), params);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toMatch(/\bno-store\b/);
  });

  it('409 PDF_OUT_OF_DATE for a DRAFT whose job has photos the PDF does not show', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue(draftOnJob(currentUrl));
    m.photoSources.mockResolvedValue({ ...NO_PHOTOS, photoUrls: ['/uploads/c1.jpg'], visitPhotos: ['/uploads/c1.jpg'] });
    const res = await GET(at('?current=1'), params);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('PDF_OUT_OF_DATE');
    expect(m.resolveServedBytes).not.toHaveBeenCalled();
  });

  it('a DRAFT PDF from before photo-aware names (signatures only) is behind once the job has photos, current otherwise', async () => {
    const legacy = `/uploads/voucher-forms/7/${issueFileName(7, sigs)}`;
    m.getVoucherFormWithOwner.mockResolvedValue(draftOnJob(legacy));
    m.photoSources.mockResolvedValue({ ...NO_PHOTOS, visitPhotos: ['/uploads/c1.jpg'] });
    expect((await GET(at('?current=1'), params)).status).toBe(409);
  });

  it('another CCR’s voucher is still 404 first — no status leaks', async () => {
    m.getVoucherFormWithOwner.mockResolvedValue({ ...draft(openOnlyUrl), createdByMobileUser: 'someone-else' });
    const res = await GET(at('?current=1'), params);
    expect(res.status).toBe(404);
  });

  it('400s a current value other than 1', async () => {
    const res = await GET(at('?current=yes'), params);
    expect(res.status).toBe(400);
    expect(m.getVoucherFormWithOwner).not.toHaveBeenCalled();
  });
});
