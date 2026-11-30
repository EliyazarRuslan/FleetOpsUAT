import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  setInterim: vi.fn(),
  put: vi.fn(),
  existing: vi.fn(),
  attach: vi.fn(),
  ensure: vi.fn(),
  readings: vi.fn(),
  photoSources: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.user }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  getVoucherFormWithOwner: m.found,
  finalizeVoucher: m.finalize,
  setInterimPdf: m.setInterim,
  findTemplate: m.findTemplate,
}));
vi.mock('@/server/vehicleVoucherForms/pdf', () => ({ renderVoucherPdf: m.render }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: m.bytes }));
vi.mock('@/server/vehicleVoucherForms/attach', () => ({ attachVoucherPdfToJob: m.attach }));
vi.mock('@/server/preopen/create', () => ({ ensurePreopenCheck: m.ensure }));
vi.mock('@/server/sharepoint/store', () => ({ putUpload: m.put, readUploadByAppUrl: m.existing }));
vi.mock('@/server/detailingPhotos', () => ({ getDetailingJobPhotoSources: m.photoSources }));
vi.mock('@/server/vehicleReadings/store', () => ({ listReadings: m.readings }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})) }));
vi.mock('@/server/vehicleVoucherForms/jobLocation', () => ({ jobLocationFor: vi.fn(async () => 'Blk 1 Toa Payoh') }));
vi.mock('@/server/vehicleCondition/pdfConditions', () => ({ loadVoucherPdfConditions: m.conditions }));
vi.mock('@/server/vehicleVoucherForms/stageSignGate', () => ({ stagesMissingReadings: m.missingReadings }));

import { createHash } from 'node:crypto';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { findVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { issueFileName } from '@/server/vehicleVoucherForms/issue';
import { voucherPhotoKey } from '@/server/vehicleVoucherForms/jobPhotos';

const NO_PHOTOS = { photoUrls: [], checklist: { front: [], back: [], obu: [], replacement: [] }, visitPhotos: [] };
/** An interim PDF's name: its signatures plus the photos it printed (none here). */
const interimName = (sigs: Parameters<typeof issueFileName>[1]) => issueFileName(7, sigs, { photoKey: voucherPhotoKey([]) });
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
  m.readings.mockResolvedValue([]);
  m.photoSources.mockResolvedValue(NO_PHOTOS);
  m.put.mockImplementation(async (a: { relativeKey: string }) => ({ appUrl: `/uploads/${a.relativeKey}` }));
  m.existing.mockResolvedValue(null);
  m.setInterim.mockImplementation(async (_id: number, pdfUrl: string) => ({ ...form, pdfUrl }));
  m.findTemplate.mockImplementation((id: string) =>
    id === 't' ? { id: 't', title: 'T', sections: [{ key: 's', signatures: [] }], footnotes: [] } : findVoucherTemplate(id));
});

describe('POST generate — vehicle conditions', () => {
  it('passes the loaded conditions to the renderer', async () => {
    const loaded = { conditions: [{ id: 'c1' }], baselines: [] };
    m.conditions.mockResolvedValue(loaded);
    expect((await call()).status).toBe(200);
    expect(m.conditions).toHaveBeenCalledWith(7, { mobileUserId: 'mu-1', name: '', email: null, role: null });
    expect(m.render.mock.calls[0][4]).toEqual({ ...loaded, jobLocation: 'Blk 1 Toa Payoh' });
  });

  it('passes an empty set when the loader has none (flag off / no schema)', async () => {
    m.conditions.mockResolvedValue({});
    await call();
    expect(m.render.mock.calls[0][4]).toEqual({ jobLocation: 'Blk 1 Toa Payoh' });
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

describe('POST generate — a PDF after each signed stage (voucher stays a draft)', () => {
  const sig = (slotKey: string, signedAt: string) => ({ slotKey, name: 'Tan', url: `/uploads/sig/${slotKey}.png`, signedAt });
  const OPEN = sig('open-hirer', '2026-11-17T09:00:00.000Z');
  const CLOSE = sig('close-hirer', '2026-11-18T09:00:00.000Z');
  const rental = { ...form, voucherType: 'rental-st-passenger', jobId: 'job-1', signatures: [OPEN] };
  const openUrl = `/uploads/voucher-forms/7/${interimName([OPEN])}`;
  // The final PDF is named apart from an interim one of the same signatures.
  const bothUrl = `/uploads/voucher-forms/7/${issueFileName(7, [OPEN, CLOSE], { final: true })}`;
  const send = (body: unknown) => POST(
    new NextRequest('http://x/api/mobile/voucher-forms/7/generate', { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: '7' }) },
  );
  const textOf = (f: Record<string, unknown>) => JSON.stringify(f.signatures ?? []);
  const as = (f: Record<string, unknown>) => m.found.mockResolvedValue({ form: f, createdByMobileUser: 'mu-1', signaturesText: textOf(f) });

  beforeEach(() => {
    m.conditions.mockResolvedValue({});
    as(rental);
  });

  it('no signed stage: 400 SIGNATURE_REQUIRED "Sign a stage first"; nothing rendered or stored', async () => {
    as({ ...rental, signatures: [] });
    const res = await call();
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'SIGNATURE_REQUIRED', error: 'Sign a stage first' });
    expect(m.render).not.toHaveBeenCalled();
    expect(m.put).not.toHaveBeenCalled();
  });

  it('no signed stage, queued generate: 409 SIGNATURE_PENDING (retryable)', async () => {
    as({ ...rental, signatures: [] });
    const res = await send({ awaitSignatures: true, expectSlots: ['open-hirer'] });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('SIGNATURE_PENDING');
  });

  it('a generate queued behind a sign that has not arrived answers pending — never a PDF lacking that stage', async () => {
    const res = await send({ awaitSignatures: true, expectSlots: ['close-hirer'] });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'SIGNATURE_PENDING' });
    expect(m.render).not.toHaveBeenCalled();
    expect(m.put).not.toHaveBeenCalled();
    expect(m.setInterim).not.toHaveBeenCalled();
    expect(m.finalize).not.toHaveBeenCalled();
  });

  it('expectSlots present on the voucher: proceeds', async () => {
    const res = await send({ awaitSignatures: true, expectSlots: ['open-hirer'] });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ pdfUrl: openUrl, final: false });
  });

  it('an older client\'s queued generate (awaitSignatures, no expectSlots) still waits for every signature', async () => {
    const res = await send({ awaitSignatures: true });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('SIGNATURE_PENDING');
    expect(m.put).not.toHaveBeenCalled();
  });

  it('prints the customer’s and the replacement’s dashboard photos under their own captions', async () => {
    m.readings.mockResolvedValueOnce([
      { role: 'REPLACEMENT', checkpoint: 'START', photoUrl: '/uploads/dash.jpg' },
      { role: 'USER', checkpoint: 'COLLECTED', photoUrl: '/uploads/customer.jpg' },
    ]);
    expect((await call()).status).toBe(200);
    expect(m.readings).toHaveBeenCalledWith({}, 'job-1');
    expect(m.render.mock.calls[0][5].labelledPhotos).toEqual([
      { url: '/uploads/customer.jpg', caption: 'CUSTOMER VEHICLE DASHBOARD (COLLECTED)' },
      { url: '/uploads/dash.jpg', caption: 'REPLACEMENT VEHICLE DASHBOARD' },
    ]);
  });

  it('rejects a malformed body', async () => {
    expect((await send({ expectSlots: Array.from({ length: 9 }, (_, i) => `s${i}`) })).status).toBe(400);
    expect((await send({ expectSlots: ['x'.repeat(61)] })).status).toBe(400);
    expect((await send({ expectSlots: 'open-hirer' })).status).toBe(400);
    expect((await send({ other: true })).status).toBe(400);
  });

  it('open signed, close not: interim PDF with close pending, stored under the signature-derived name, still DRAFT', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toMatchObject({ pdfUrl: openUrl, final: false });
    expect(json.data.voucher.status).toBe('DRAFT');
    expect(m.render.mock.calls[0][5]).toEqual({ pendingSections: new Set(['close']), labelledPhotos: [] });
    expect(m.put).toHaveBeenCalledTimes(1);
    expect(m.put.mock.calls[0][0]).toMatchObject({ relativeKey: `voucher-forms/7/${interimName([OPEN])}`, category: 'voucher-forms' });
    expect(m.setInterim).toHaveBeenCalledWith(7, openUrl, JSON.stringify([OPEN]));
    expect(m.finalize).not.toHaveBeenCalled();
  });

  it('replay of the same issue: same file, same url, nothing rendered or uploaded again', async () => {
    as({ ...rental, pdfUrl: openUrl });
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ pdfUrl: openUrl, final: false });
    expect(m.render).not.toHaveBeenCalled();
    expect(m.put).not.toHaveBeenCalled();
    expect(m.setInterim).not.toHaveBeenCalled();
    expect(m.finalize).not.toHaveBeenCalled();
  });

  it('photos taken after the stage was signed: the draft re-renders under a new name with them, captioned by group', async () => {
    as({ ...rental, pdfUrl: openUrl });
    m.photoSources.mockResolvedValue({
      ...NO_PHOTOS,
      photoUrls: ['/uploads/c1.jpg', '/uploads/r1.jpg', '/uploads/voucher-forms/7/old.pdf'],
      visitPhotos: ['/uploads/c1.jpg', '/uploads/c2.jpg'],
      checklist: { ...NO_PHOTOS.checklist, replacement: ['/uploads/r1.jpg'] },
    });
    const res = await call();
    expect(res.status).toBe(200);
    const { pdfUrl } = (await res.json()).data;
    expect(pdfUrl).not.toBe(openUrl);
    // Same signatures — only the photo part of the name moved.
    expect(pdfUrl.slice(0, -12)).toBe(openUrl.slice(0, -12));
    expect(m.render).toHaveBeenCalledTimes(1);
    expect(m.render.mock.calls[0][5].labelledPhotos).toEqual([
      { url: '/uploads/c1.jpg', caption: 'CUSTOMER VEHICLE 1' },
      { url: '/uploads/c2.jpg', caption: 'CUSTOMER VEHICLE 2' },
      { url: '/uploads/r1.jpg', caption: 'REPLACEMENT VEHICLE 1' },
    ]);
    expect(m.setInterim).toHaveBeenCalledWith(7, pdfUrl, JSON.stringify([OPEN]));
  });

  it('the voucher’s own PDF landing on the job does not count as a new photo (no re-render loop)', async () => {
    as({ ...rental, pdfUrl: openUrl });
    m.photoSources.mockResolvedValue({ ...NO_PHOTOS, photoUrls: [openUrl] });
    const res = await call();
    expect((await res.json()).data.pdfUrl).toBe(openUrl);
    expect(m.render).not.toHaveBeenCalled();
  });

  it('two issues of the same signatures racing past pdf_url: one upload, the same url for both', async () => {
    // The second request finds the first one's file under the same key.
    m.existing.mockResolvedValueOnce(null).mockResolvedValue({ buffer: Buffer.from('%PDF-1.7 first\n%%EOF\n'), contentType: 'application/pdf' });
    const first = await (await call()).json();
    const second = await (await call()).json();
    expect(second.data.pdfUrl).toBe(first.data.pdfUrl);
    expect(m.put).toHaveBeenCalledTimes(1);
    expect(m.setInterim.mock.calls).toEqual([[7, openUrl, JSON.stringify([OPEN])], [7, openUrl, JSON.stringify([OPEN])]]);
  });

  it('the file for this signature set is already stored (earlier attempt stopped before pointing at it): reused, never overwritten', async () => {
    m.existing.mockResolvedValue({ buffer: Buffer.from('%PDF-1.7 earlier\n%%EOF\n'), contentType: 'application/pdf' });
    const res = await call();
    expect(res.status).toBe(200);
    expect(m.existing).toHaveBeenCalledWith(openUrl);
    expect(m.put).not.toHaveBeenCalled();
    expect(m.setInterim).toHaveBeenCalledWith(7, openUrl, JSON.stringify([OPEN]));
  });

  it('the stored file is not a complete PDF (a write cut short): the fresh render is stored over it, logged once without contents', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.render.mockResolvedValue(Buffer.from('%PDF-1.7 fresh\n%%EOF\n'));
    m.existing.mockResolvedValue({ buffer: Buffer.from('%PDF-1.7 truncated-secret'), contentType: 'application/pdf' });
    const res = await call();
    expect(res.status).toBe(200);
    expect(m.put).toHaveBeenCalledTimes(1);
    expect(m.put).toHaveBeenCalledWith(expect.objectContaining({ relativeKey: openUrl.slice('/uploads/'.length), buffer: Buffer.from('%PDF-1.7 fresh\n%%EOF\n') }));
    expect(m.setInterim).toHaveBeenCalledWith(7, openUrl, JSON.stringify([OPEN]));
    expect(err).toHaveBeenCalledTimes(1);
    const logged = err.mock.calls[0].map(String).join(' ');
    expect(logged).toContain('7');
    expect(logged).toContain(interimName([OPEN]));
    expect(logged).not.toContain('truncated-secret');
    err.mockRestore();
  });

  it('the existence check fails: 500 (retryable), nothing written over the file', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.existing.mockRejectedValue(new Error('graph down'));
    expect((await call()).status).toBe(500);
    expect(m.put).not.toHaveBeenCalled();
    expect(m.setInterim).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it('every required slot signed: finalises as today (SIGNED, final: true)', async () => {
    as({ ...rental, signatures: [OPEN, CLOSE], pdfUrl: openUrl });
    m.finalize.mockImplementation(async (_id: number, pdfUrl: string) => ({ ...rental, signatures: [OPEN, CLOSE], status: 'SIGNED', pdfUrl }));
    const res = await call();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toMatchObject({ pdfUrl: bothUrl, final: true });
    expect(json.data.voucher.status).toBe('SIGNED');
    expect(m.render.mock.calls[0][5]).toEqual({ pendingSections: new Set(), labelledPhotos: [] });
    expect(m.finalize).toHaveBeenCalledWith(7, bothUrl);
    expect(m.setInterim).not.toHaveBeenCalled();
  });

  it('a later call on the signed voucher returns its stored PDF', async () => {
    as({ ...rental, signatures: [OPEN, CLOSE], status: 'SIGNED', pdfUrl: bothUrl });
    const res = await call();
    expect((await res.json()).data).toMatchObject({ pdfUrl: bothUrl, final: true });
    expect(m.render).not.toHaveBeenCalled();
  });

  it('readings missing on a signed stage: 409 STAGE_INCOMPLETE, nothing uploaded', async () => {
    m.missingReadings.mockResolvedValue(['Open rental']);
    const res = await call();
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('STAGE_INCOMPLETE');
    expect(m.put).not.toHaveBeenCalled();
    expect(m.setInterim).not.toHaveBeenCalled();
  });

  it('signature image changed: 409 SIGNATURE_MISMATCH, pdf_url unchanged', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const signed = { ...OPEN, sha256: createHash('sha256').update('signed').digest('hex') };
    as({ ...rental, signatures: [signed] });
    m.bytes.mockResolvedValue(Buffer.from('swapped'));
    m.render.mockImplementation(async (_f: unknown, _t: unknown, load: (u: string) => Promise<Buffer | null>) => {
      await load(OPEN.url);
      return Buffer.from('%PDF');
    });
    const res = await call();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'SIGNATURE_MISMATCH', slots: ['open-hirer'] });
    expect(m.put).not.toHaveBeenCalled();
    expect(m.setInterim).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it('job attachment: each issue attaches its PDF (attach.ts drops this voucher’s earlier ones)', async () => {
    await call();
    expect(m.attach).toHaveBeenCalledWith(expect.objectContaining({ pdfUrl: openUrl }));
    m.attach.mockClear();
    as({ ...rental, signatures: [OPEN, CLOSE], pdfUrl: openUrl });
    m.finalize.mockImplementation(async (_id: number, pdfUrl: string) => ({ ...rental, status: 'SIGNED', pdfUrl }));
    await call();
    expect(m.attach).toHaveBeenCalledWith(expect.objectContaining({ pdfUrl: bothUrl }));
  });

  it('the voucher was finalised meanwhile: answers the final PDF, no interim written over it', async () => {
    m.setInterim.mockResolvedValue(null);
    m.found
      .mockResolvedValueOnce({ form: rental, createdByMobileUser: 'mu-1' })
      .mockResolvedValueOnce({ form: { ...rental, status: 'SIGNED', pdfUrl: bothUrl }, createdByMobileUser: 'mu-1' });
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ pdfUrl: bothUrl, final: true });
    expect(m.attach).not.toHaveBeenCalled();
  });

  it('exchange, job with no replacement vehicle: both customer stages signed finalise it on a final PDF without Form 2 (VF-000037)', async () => {
    const CIN = sig('cust-in-customer', '2026-11-25T02:00:00.000Z');
    const COUT = sig('cust-out-customer', '2026-11-25T03:00:00.000Z');
    const interimUrl = `/uploads/voucher-forms/7/${interimName([CIN, COUT])}`;
    const finalUrl = `/uploads/voucher-forms/7/${issueFileName(7, [CIN, COUT], { final: true })}`;
    const noRepl = { ...form, voucherType: 'exchange-commercial', jobId: 'job-1', signatures: [CIN, COUT], pdfUrl: interimUrl, noReplacement: true };
    as(noRepl);
    m.finalize.mockImplementation(async (_id: number, pdfUrl: string) => ({ ...noRepl, status: 'SIGNED', pdfUrl }));
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ pdfUrl: finalUrl, final: true });
    expect(finalUrl).not.toBe(interimUrl);
    expect(m.finalize).toHaveBeenCalledWith(7, finalUrl);
    expect((m.render.mock.calls[0][1] as { sections: { key: string }[] }).sections.map((x) => x.key)).toEqual(['details', 'cust-in', 'cust-out']);
  });

  describe('two interim issues racing (guarded on the signatures the PDF was issued for)', () => {
    const exchange = { ...form, voucherType: 'exchange-passenger', jobId: 'job-1' };
    const CIN = sig('cust-in-customer', '2026-11-17T09:00:00.000Z');
    const COUT = sig('cust-out-customer', '2026-11-17T10:00:00.000Z');
    const older = { ...exchange, signatures: [CIN] };
    const newer = { ...exchange, signatures: [CIN, COUT] };
    const newerUrl = `/uploads/voucher-forms/7/${interimName([CIN, COUT])}`;
    const olderUrl = `/uploads/voucher-forms/7/${interimName([CIN])}`;

    it('the older set loses the guarded write: re-reads once and issues for the signatures now stored', async () => {
      m.found
        .mockResolvedValueOnce({ form: older, createdByMobileUser: 'mu-1', signaturesText: textOf(older) })
        .mockResolvedValueOnce({ form: newer, createdByMobileUser: 'mu-1', signaturesText: textOf(newer) });
      m.setInterim.mockResolvedValueOnce(null).mockImplementationOnce(async (_id: number, pdfUrl: string) => ({ ...newer, pdfUrl }));
      const res = await call();
      expect(res.status).toBe(200);
      expect((await res.json()).data).toMatchObject({ pdfUrl: newerUrl, final: false });
      expect(m.setInterim.mock.calls).toEqual([[7, olderUrl, textOf(older)], [7, newerUrl, textOf(newer)]]);
      expect(m.attach).toHaveBeenCalledTimes(1);
      expect(m.attach).toHaveBeenCalledWith(expect.objectContaining({ pdfUrl: newerUrl }));
    });

    it('loses twice: one retry only, then 409 SIGNATURE_PENDING (retryable) — no loop, no attach', async () => {
      m.found.mockResolvedValue({ form: older, createdByMobileUser: 'mu-1', signaturesText: textOf(older) });
      m.setInterim.mockResolvedValue(null);
      const res = await call();
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe('SIGNATURE_PENDING');
      expect(m.setInterim).toHaveBeenCalledTimes(2);
      expect(m.attach).not.toHaveBeenCalled();
    });
  });

  it('a voided voucher: 409 VOUCHER_LOCKED', async () => {
    as({ ...rental, status: 'VOID' });
    const res = await call();
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('VOUCHER_LOCKED');
  });
});

describe('POST generate — pre-open check creation (Task 2.8)', () => {
  const STAFF = { slotKey: 'preopen-staff', name: 'Tan', url: '/uploads/sig/preopen-staff.png', signedAt: '2026-11-17T09:00:00.000Z' };
  const preForm = { ...form, voucherType: 'pre-open-check', signatures: [STAFF] };
  const signedPre = { ...preForm, status: 'SIGNED', pdfUrl: '/uploads/voucher-forms/7/a.pdf' };
  let err: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    m.ensure.mockResolvedValue({ created: true });
    m.conditions.mockResolvedValue({});
    m.findTemplate.mockImplementation((id: string) => (id === 'pre-open-check' ? PREOPEN_TEMPLATE : findVoucherTemplate(id)));
    m.found.mockResolvedValue({ form: preForm, createdByMobileUser: 'mu-1' });
    m.finalize.mockResolvedValue(signedPre);
    err = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    err.mockRestore();
  });

  it('its one signature makes the issue final: called once with the voucher id, after finalize and attach', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).data.final).toBe(true);
    expect(m.setInterim).not.toHaveBeenCalled();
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

  it('not called for a rental voucher, interim or final', async () => {
    const OPEN = { ...STAFF, slotKey: 'open-hirer' };
    const CLOSE = { ...STAFF, slotKey: 'close-hirer' };
    const rental = { ...form, voucherType: 'rental-st-passenger', signatures: [OPEN] };
    m.found.mockResolvedValue({ form: rental, createdByMobileUser: 'mu-1', signaturesText: JSON.stringify([OPEN]) });
    expect((await (await call()).json()).data.final).toBe(false);
    m.found.mockResolvedValue({ form: { ...rental, signatures: [OPEN, CLOSE] }, createdByMobileUser: 'mu-1' });
    m.finalize.mockResolvedValue({ ...rental, status: 'SIGNED' });
    expect((await (await call()).json()).data.final).toBe(true);
    expect(m.ensure).not.toHaveBeenCalled();
  });

  it('not called on a refused path (voucher locked, readings missing)', async () => {
    m.found.mockResolvedValue({ form: { ...preForm, status: 'VOID' }, createdByMobileUser: 'mu-1' });
    expect((await call()).status).toBe(409);
    m.found.mockResolvedValue({ form: preForm, createdByMobileUser: 'mu-1' });
    m.missingReadings.mockResolvedValue(['Bodywork & exterior']);
    expect((await call()).status).toBe(409);
    expect(m.ensure).not.toHaveBeenCalled();
  });

  it('flag off: not called and the response is the plain issue answer', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    const res = await call();
    expect(res.status).toBe(200);
    expect(m.ensure).not.toHaveBeenCalled();
    const pdfUrl = m.finalize.mock.calls[0][1];
    expect(await res.text()).toBe(JSON.stringify({ success: true, data: { pdfUrl, voucher: signedPre, final: true } }));
  });

  it('flag off on the already-SIGNED path: not called, body unchanged', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    m.found.mockResolvedValue({ form: signedPre, createdByMobileUser: 'mu-1' });
    const res = await call();
    expect(m.ensure).not.toHaveBeenCalled();
    expect(await res.text()).toBe(JSON.stringify({ success: true, data: { pdfUrl: signedPre.pdfUrl, voucher: signedPre, final: true } }));
  });
});

describe('POST generate — Service Breakdown Form', () => {
  const SIG_BYTES = Buffer.from('png');
  const sig = (slotKey: string) => ({
    slotKey, name: 'Tan', url: `/uploads/breakdown-photos/unlinked/mu-1/${slotKey}.png`, signedAt: '2026-11-30T02:00:00.000Z',
    sha256: createHash('sha256').update(SIG_BYTES).digest('hex'),
  });
  const breakdownForm = (slots: string[]) => ({ ...form, voucherType: 'service-breakdown', signatures: slots.map(sig) });
  beforeEach(() => {
    m.conditions.mockResolvedValue({});
    m.bytes.mockResolvedValue(SIG_BYTES);
  });

  it('issues the final PDF once Done by and Acknowledged by are both signed', async () => {
    m.found.mockResolvedValue({ form: breakdownForm(['breakdown-staff', 'breakdown-customer']), createdByMobileUser: 'mu-1' });
    const res = await call();
    expect(res.status).toBe(200);
    expect(m.finalize).toHaveBeenCalled();
    expect(m.render.mock.calls[0][1]).toMatchObject({ id: 'service-breakdown' });
  });

  // The phone does not ask after Done by alone (stageIssueRules); a direct call is refused, never issued.
  it('with only the staff signature there is no signed stage to print', async () => {
    m.found.mockResolvedValue({ form: breakdownForm(['breakdown-staff']), createdByMobileUser: 'mu-1' });
    const res = await call();
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('SIGNATURE_REQUIRED');
    expect(m.finalize).not.toHaveBeenCalled();
    expect(m.render).not.toHaveBeenCalled();
  });
});
