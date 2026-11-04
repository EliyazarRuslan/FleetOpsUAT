import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(),
  found: vi.fn(),
  render: vi.fn(),
  conditions: vi.fn(),
  finalize: vi.fn(),
  bytes: vi.fn(),
  attach: vi.fn(),
  ensure: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.user }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  getVoucherFormWithOwner: m.found,
  finalizeVoucher: m.finalize,
  findTemplate: () => ({ id: 't', title: 'T', sections: [{ key: 's', signatures: [] }], footnotes: [] }),
}));
vi.mock('@/server/vehicleVoucherForms/pdf', () => ({ renderVoucherPdf: m.render }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: m.bytes }));
vi.mock('@/server/vehicleVoucherForms/attach', () => ({ attachVoucherPdfToJob: m.attach }));
vi.mock('@/server/preopen/create', () => ({ ensurePreopenCheck: m.ensure }));
vi.mock('@/server/sharepoint/store', () => ({ putUpload: vi.fn(async (a: { relativeKey: string }) => ({ appUrl: `/uploads/${a.relativeKey}` })) }));
vi.mock('@/server/detailingPhotos', () => ({ getDetailingJobPhotoUrls: vi.fn(async () => []) }));
vi.mock('@/server/vehicleCondition/pdfConditions', () => ({ loadVoucherPdfConditions: m.conditions }));

import { createHash } from 'node:crypto';
import { POST } from './route';

const form = { id: 7, status: 'DRAFT', voucherType: 't', jobId: null, vehicleNumber: 'SNB1', signatures: [], pdfUrl: null };
const call = () => POST(new NextRequest('http://x/api/mobile/voucher-forms/7/generate', { method: 'POST', body: '' }), {
  params: Promise.resolve({ id: '7' }),
});

beforeEach(() => {
  vi.clearAllMocks();
  m.user.mockResolvedValue({ id: 'mu-1' });
  m.found.mockResolvedValue({ form, createdByMobileUser: 'mu-1' });
  m.render.mockResolvedValue(Buffer.from('%PDF'));
  m.finalize.mockResolvedValue({ ...form, status: 'SIGNED' });
});

describe('POST generate — vehicle conditions', () => {
  it('passes the loaded conditions to the renderer', async () => {
    const loaded = { conditions: [{ id: 'c1' }], baselines: [] };
    m.conditions.mockResolvedValue(loaded);
    expect((await call()).status).toBe(200);
    expect(m.conditions).toHaveBeenCalledWith(7, 'mu-1');
    expect(m.render.mock.calls[0][4]).toBe(loaded);
  });

  it('passes an empty set when the loader has none (flag off / no schema)', async () => {
    m.conditions.mockResolvedValue({});
    await call();
    expect(m.render.mock.calls[0][4]).toEqual({});
  });

  it('fails (5xx, retryable) rather than printing without conditions when they cannot be read', async () => {
    m.conditions.mockRejectedValue(new Error('db down'));
    expect((await call()).status).toBe(500);
    expect(m.render).not.toHaveBeenCalled();
  });

  it('never loads conditions for someone else\'s voucher', async () => {
    m.found.mockResolvedValue({ form, createdByMobileUser: 'mu-2' });
    expect((await call()).status).toBe(404);
    expect(m.conditions).not.toHaveBeenCalled();
  });
});

describe('POST generate — signed signature integrity (M1)', () => {
  const SIG = '/uploads/breakdown-photos/unlinked/mu-1/p1.png';
  const signedBytes = Buffer.from('signed-png');
  const signedForm = {
    ...form,
    signatures: [{ slotKey: 'open-hirer', name: 'Tan', url: SIG, signedAt: 'x', sha256: createHash('sha256').update(signedBytes).digest('hex') }],
  };
  beforeEach(() => {
    m.conditions.mockResolvedValue({});
    m.found.mockResolvedValue({ form: signedForm, createdByMobileUser: 'mu-1' });
    // The renderer pulls each signature through the loader it is handed.
    m.render.mockImplementation(async (_f: unknown, _t: unknown, load: (u: string) => Promise<Buffer | null>) => {
      await load(SIG);
      return Buffer.from('%PDF');
    });
  });

  it('prints and finalizes when the stored PNG still matches the sign-time hash', async () => {
    m.bytes.mockResolvedValue(signedBytes);
    expect((await call()).status).toBe(200);
    expect(m.finalize).toHaveBeenCalled();
  });

  it('409 SIGNATURE_MISMATCH and nothing finalized when the PNG was swapped after signing', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.bytes.mockResolvedValue(Buffer.from('swapped'));
    const res = await call();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'SIGNATURE_MISMATCH', slots: ['open-hirer'] });
    expect(m.finalize).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('POST generate — pre-open check creation (Task 2.8)', () => {
  const preForm = { ...form, voucherType: 'pre-open-check' };
  const signedPre = { ...preForm, status: 'SIGNED', pdfUrl: '/uploads/voucher-forms/7/a.pdf' };
  let err: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    m.ensure.mockResolvedValue({ created: true });
    m.conditions.mockResolvedValue({});
    m.found.mockResolvedValue({ form: preForm, createdByMobileUser: 'mu-1' });
    m.finalize.mockResolvedValue(signedPre);
    err = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    err.mockRestore();
  });

  it('success path: called once with the voucher id, after finalize and attach', async () => {
    expect((await call()).status).toBe(200);
    expect(m.ensure).toHaveBeenCalledTimes(1);
    expect(m.ensure).toHaveBeenCalledWith(7);
    const ensureOrder = m.ensure.mock.invocationCallOrder[0];
    expect(m.finalize.mock.invocationCallOrder[0]).toBeLessThan(ensureOrder);
    expect(m.attach.mock.invocationCallOrder[0]).toBeLessThan(ensureOrder);
  });

  it('already-SIGNED early return (offline replay): still called once', async () => {
    m.found.mockResolvedValue({ form: signedPre, createdByMobileUser: 'mu-1' });
    const res = await call();
    expect(res.status).toBe(200);
    expect(m.render).not.toHaveBeenCalled();
    expect(m.ensure).toHaveBeenCalledTimes(1);
    expect(m.ensure).toHaveBeenCalledWith(7);
  });

  it('lost-race branch: called once for the winner voucher', async () => {
    m.finalize.mockResolvedValue(null);
    m.found
      .mockResolvedValueOnce({ form: preForm, createdByMobileUser: 'mu-1' })
      .mockResolvedValueOnce({ form: signedPre, createdByMobileUser: 'mu-1' });
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).data.pdfUrl).toBe(signedPre.pdfUrl);
    expect(m.ensure).toHaveBeenCalledTimes(1);
    expect(m.ensure).toHaveBeenCalledWith(7);
  });

  it('never fails the response when ensurePreopenCheck rejects', async () => {
    m.ensure.mockRejectedValue(new Error('db down'));
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
    expect(err).toHaveBeenCalledWith(expect.stringMatching(/^\[preopen\] /), 7, expect.any(Error));
  });

  it('not called for a rental voucher type', async () => {
    m.found.mockResolvedValue({ form, createdByMobileUser: 'mu-1' });
    m.finalize.mockResolvedValue({ ...form, status: 'SIGNED' });
    expect((await call()).status).toBe(200);
    expect(m.ensure).not.toHaveBeenCalled();
  });

  it('not called on a non-200 path (voucher locked)', async () => {
    m.found.mockResolvedValue({ form: { ...preForm, status: 'VOID' }, createdByMobileUser: 'mu-1' });
    expect((await call()).status).toBe(409);
    expect(m.ensure).not.toHaveBeenCalled();
  });

  it('flag off: not called and the response body is byte-identical to today', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    const res = await call();
    expect(res.status).toBe(200);
    expect(m.ensure).not.toHaveBeenCalled();
    const pdfUrl = m.finalize.mock.calls[0][1];
    expect(await res.text()).toBe(JSON.stringify({ success: true, data: { pdfUrl, voucher: signedPre } }));
  });

  it('flag off on the already-SIGNED path: not called, body unchanged', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    m.found.mockResolvedValue({ form: signedPre, createdByMobileUser: 'mu-1' });
    const res = await call();
    expect(m.ensure).not.toHaveBeenCalled();
    expect(await res.text()).toBe(JSON.stringify({ success: true, data: { pdfUrl: signedPre.pdfUrl, voucher: signedPre } }));
  });
});
