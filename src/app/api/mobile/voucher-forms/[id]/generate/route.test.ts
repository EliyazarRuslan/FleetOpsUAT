import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(),
  found: vi.fn(),
  render: vi.fn(),
  conditions: vi.fn(),
  finalize: vi.fn(),
  bytes: vi.fn(),
  findTemplate: vi.fn(),
  missingReadings: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.user }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  getVoucherFormWithOwner: m.found,
  finalizeVoucher: m.finalize,
  findTemplate: m.findTemplate,
}));
vi.mock('@/server/vehicleVoucherForms/pdf', () => ({ renderVoucherPdf: m.render }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: m.bytes }));
vi.mock('@/server/vehicleVoucherForms/attach', () => ({ attachVoucherPdfToJob: vi.fn() }));
vi.mock('@/server/sharepoint/store', () => ({ putUpload: vi.fn(async (a: { relativeKey: string }) => ({ appUrl: `/uploads/${a.relativeKey}` })) }));
vi.mock('@/server/detailingPhotos', () => ({ getDetailingJobPhotoUrls: vi.fn(async () => []) }));
vi.mock('@/server/vehicleCondition/pdfConditions', () => ({ loadVoucherPdfConditions: m.conditions }));
vi.mock('@/server/vehicleVoucherForms/stageSignGate', () => ({ stagesMissingReadings: m.missingReadings }));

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
  m.missingReadings.mockResolvedValue([]);
  m.findTemplate.mockImplementation((id: string) =>
    id === 't' ? { id: 't', title: 'T', sections: [{ key: 's', signatures: [] }], footnotes: [] } : null);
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

describe('POST generate — readings on every signed condition stage', () => {
  it('409 STAGE_INCOMPLETE naming the stage; nothing rendered or finalized', async () => {
    m.conditions.mockResolvedValue({});
    m.missingReadings.mockResolvedValue(['Close rental']);
    const res = await call();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false, code: 'STAGE_INCOMPLETE',
      error: 'Readings are missing for Close rental — open the voucher and complete them.',
    });
    expect(m.missingReadings).toHaveBeenCalledWith(expect.objectContaining({ id: 't' }), 7, []);
    expect(m.render).not.toHaveBeenCalled();
    expect(m.finalize).not.toHaveBeenCalled();
  });

  it('an already issued voucher answers its stored PDF without the check', async () => {
    m.found.mockResolvedValue({ form: { ...form, status: 'SIGNED', pdfUrl: '/uploads/voucher-forms/7/a.pdf' }, createdByMobileUser: 'mu-1' });
    expect((await call()).status).toBe(200);
    expect(m.missingReadings).not.toHaveBeenCalled();
  });
});

describe('POST generate — a voucher saved on an old form', () => {
  it('a draft: 409 FORM_RETIRED, nothing rendered or finalized', async () => {
    m.found.mockResolvedValue({ form: { ...form, voucherType: 'ccr-st-rental-commercial' }, createdByMobileUser: 'mu-1' });
    const res = await call();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'FORM_RETIRED', error: "This voucher was started on an old form and can't be continued. Start a new one." });
    expect(m.render).not.toHaveBeenCalled();
    expect(m.finalize).not.toHaveBeenCalled();
  });

  it('already signed: answers its stored PDF as before (an offline replay is a no-op)', async () => {
    const pdfUrl = '/uploads/voucher-forms/7/old.pdf';
    m.found.mockResolvedValue({ form: { ...form, voucherType: 'swop-passenger', status: 'SIGNED', pdfUrl }, createdByMobileUser: 'mu-1' });
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).data.pdfUrl).toBe(pdfUrl);
    expect(m.render).not.toHaveBeenCalled();
  });
});
