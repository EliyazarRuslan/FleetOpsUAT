import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  createVoucherForm: vi.fn(),
  listVoucherForms: vi.fn(),
  findTemplate: vi.fn(),
  getVoucherFormWithOwner: vi.fn(),
  addSignature: vi.fn(),
  finalizeVoucher: vi.fn(),
  renderVoucherPdf: vi.fn(),
  attachVoucherPdfToJob: vi.fn(),
  loadUploadBytes: vi.fn(),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  unlink: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({
  getMobileUserFromRequest: m.getMobileUserFromRequest,
}));
const access = vi.hoisted(() => ({ callerJobAccess: vi.fn(), getReadPool: vi.fn() }));
vi.mock('@/lib/db', () => ({ getReadPool: access.getReadPool }));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: access.callerJobAccess }));
const preopenSchema = vi.hoisted(() => ({ hasPreopenQcSchema: vi.fn() }));
vi.mock('@/server/preopen/schema', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/preopen/schema')>()),
  hasPreopenQcSchema: preopenSchema.hasPreopenQcSchema,
}));
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  createVoucherForm: m.createVoucherForm,
  listVoucherForms: m.listVoucherForms,
  findTemplate: m.findTemplate,
  getVoucherFormWithOwner: m.getVoucherFormWithOwner,
  addSignature: m.addSignature,
  finalizeVoucher: m.finalizeVoucher,
  SectionLockedError: class SectionLockedError extends Error {
    sections: string[];
    constructor(sections: string[]) { super('This part of the form was signed and is locked'); this.sections = sections; }
  },
}));
vi.mock('@/server/vehicleVoucherForms/pdf', () => ({
  renderVoucherPdf: m.renderVoucherPdf,
}));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({
  loadUploadBytes: m.loadUploadBytes,
}));
vi.mock('@/server/vehicleVoucherForms/attach', () => ({
  attachVoucherPdfToJob: m.attachVoucherPdfToJob,
}));
vi.mock('node:fs/promises', () => ({
  default: { mkdir: m.mkdir, writeFile: m.writeFile, unlink: m.unlink },
}));

import { POST, GET } from './route';
import { POST as SIGN } from './[id]/sign/route';
import { POST as GENERATE } from './[id]/generate/route';

const TEMPLATE = {
  id: 'spare-key-undertaking',
  sections: [
    {
      key: 'main',
      signatures: [
        { key: 'hirer', label: 'Hirer', signer: 'CUSTOMER', required: true },
        { key: 'ccr', label: 'CCR', signer: 'STAFF' },
      ],
    },
  ],
};

const DRAFT = {
  id: 42,
  voucherNo: 'VF-000042',
  voucherType: 'spare-key-undertaking',
  status: 'DRAFT',
  jobId: 'JOB-1',
  signatures: [{ slotKey: 'hirer', name: 'Tan', url: '/uploads/sig/a.png', signedAt: 'x' }],
  pdfUrl: null,
};

function jsonReq(url: string, body: unknown, method = 'POST') {
  return new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json', authorization: 'Bearer t' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const OWN_SIG = '/uploads/breakdown-photos/unlinked/mu-1/sig-1.png';
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  access.getReadPool.mockResolvedValue({ read: true });
  access.callerJobAccess.mockResolvedValue('OK');
  preopenSchema.hasPreopenQcSchema.mockResolvedValue(true);
  m.getMobileUserFromRequest.mockResolvedValue({
    id: 'mu-1', email: 'ccr@gbcr.com.sg', fullName: 'CCR Tan',
  });
  m.findTemplate.mockReturnValue(TEMPLATE);
  m.createVoucherForm.mockResolvedValue(DRAFT);
  m.listVoucherForms.mockResolvedValue([DRAFT]);
  m.getVoucherFormWithOwner.mockResolvedValue({ form: DRAFT, createdByMobileUser: 'mu-1' });
  m.addSignature.mockResolvedValue(DRAFT);
  m.finalizeVoucher.mockResolvedValue({ ...DRAFT, status: 'SIGNED', pdfUrl: '/uploads/x.pdf' });
  m.renderVoucherPdf.mockResolvedValue(Buffer.from('%PDF-1.7'));
  m.attachVoucherPdfToJob.mockResolvedValue(undefined);
  m.mkdir.mockResolvedValue(undefined);
  m.writeFile.mockResolvedValue(undefined);
  m.unlink.mockResolvedValue(undefined);
});

describe('POST /api/mobile/voucher-forms', () => {
  it('401 unauthenticated', async () => {
    m.getMobileUserFromRequest.mockResolvedValueOnce(null);
    const res = await POST(jsonReq('http://x/api/mobile/voucher-forms', { voucherType: 'a', formData: {} }));
    expect(res.status).toBe(401);
  });

  it('400 on an unknown voucher type', async () => {
    m.findTemplate.mockReturnValueOnce(null);
    const res = await POST(
      jsonReq('http://x/api/mobile/voucher-forms', { voucherType: 'not-a-voucher', formData: {} }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Unknown voucher type/);
    expect(m.createVoucherForm).not.toHaveBeenCalled();
  });

  it('400 when formData is missing', async () => {
    const res = await POST(
      jsonReq('http://x/api/mobile/voucher-forms', { voucherType: 'spare-key-undertaking' }),
    );
    expect(res.status).toBe(400);
  });

  it('400 on a non-primitive form value', async () => {
    const res = await POST(
      jsonReq('http://x/api/mobile/voucher-forms', {
        voucherType: 'spare-key-undertaking',
        formData: { 'main.a': { nested: true } },
      }),
    );
    expect(res.status).toBe(400);
  });

  it('a jobId the caller is not on: created without the job link (manual), logged', async () => {
    access.callerJobAccess.mockResolvedValueOnce('NOT_ASSIGNED');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await POST(
      jsonReq('http://x/api/mobile/voucher-forms', {
        voucherType: 'spare-key-undertaking', jobId: 'JOB-9', formData: {},
      }),
    );
    expect(res.status).toBe(201);
    expect(access.callerJobAccess).toHaveBeenCalledWith({ read: true }, 'JOB-9', expect.objectContaining({ id: 'mu-1' }));
    expect(m.createVoucherForm).toHaveBeenCalledWith(expect.objectContaining({ jobId: null }));
    expect(warn).toHaveBeenCalledWith('[vouchers] job link dropped: caller not on job', expect.objectContaining({ jobId: 'JOB-9' }));
    warn.mockRestore();
  });

  it('a manual voucher (no jobId) skips the job check', async () => {
    const res = await POST(jsonReq('http://x/api/mobile/voucher-forms', { voucherType: 'spare-key-undertaking', formData: {} }));
    expect(res.status).toBe(201);
    expect(access.callerJobAccess).not.toHaveBeenCalled();
  });

  it('201 and stamps the caller as creator', async () => {
    const res = await POST(
      jsonReq('http://x/api/mobile/voucher-forms', {
        voucherType: 'spare-key-undertaking',
        jobId: 'JOB-1',
        formData: { 'main.hirerName': 'Tan' },
      }),
    );
    expect(res.status).toBe(201);
    expect(m.createVoucherForm).toHaveBeenCalledWith(
      expect.objectContaining({ createdBy: { id: 'mu-1', name: 'CCR Tan' } }),
    );
  });
});

describe('POST /api/mobile/voucher-forms — pre-open-check gate', () => {
  // The store's findTemplate resolves the pre-open id (records keep rendering),
  // so the route is the only refusal while the feature is off.
  const PREOPEN = { id: 'pre-open-check', sections: [] };
  const create = () => POST(jsonReq('http://x/api/mobile/voucher-forms', { voucherType: 'pre-open-check', formData: {} }));
  beforeEach(() => m.findTemplate.mockReturnValue(PREOPEN));
  afterEach(() => vi.unstubAllEnvs());

  it('flag off: 400 with today’s exact unknown-type body; nothing created', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    const res = await create();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ success: false, error: 'Unknown voucher type: pre-open-check' });
    expect(m.createVoucherForm).not.toHaveBeenCalled();
    // HARD RULE 4: flag off means no extra DB read.
    expect(preopenSchema.hasPreopenQcSchema).not.toHaveBeenCalled();
    expect(access.getReadPool).not.toHaveBeenCalled();
  });

  it('both flags on but the schema is absent: the same 400; nothing created', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    preopenSchema.hasPreopenQcSchema.mockResolvedValue(false);
    const res = await create();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ success: false, error: 'Unknown voucher type: pre-open-check' });
    expect(m.createVoucherForm).not.toHaveBeenCalled();
    expect(preopenSchema.hasPreopenQcSchema).toHaveBeenCalledWith({ read: true });
  });

  it('pre-open on but vehicle condition off: the same 400', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', '');
    const res = await create();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ success: false, error: 'Unknown voucher type: pre-open-check' });
    expect(m.createVoucherForm).not.toHaveBeenCalled();
  });

  it('both on: proceeds to create', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    const res = await create();
    expect(res.status).toBe(201);
    expect(m.createVoucherForm).toHaveBeenCalledWith(expect.objectContaining({ voucherType: 'pre-open-check' }));
  });

  it('other voucher types are not gated by the pre-open flags', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', '');
    m.findTemplate.mockReturnValue(TEMPLATE);
    const res = await POST(jsonReq('http://x/api/mobile/voucher-forms', { voucherType: 'spare-key-undertaking', formData: {} }));
    expect(res.status).toBe(201);
    expect(preopenSchema.hasPreopenQcSchema).not.toHaveBeenCalled();
  });
});

describe('GET /api/mobile/voucher-forms', () => {
  it('scopes the list to the caller', async () => {
    const req = new NextRequest('http://x/api/mobile/voucher-forms?jobId=JOB-1', {
      headers: { authorization: 'Bearer t' },
    });
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(m.listVoucherForms).toHaveBeenCalledWith({
      jobId: 'JOB-1',
      createdByMobileUserId: 'mu-1',
    });
  });
});

describe('POST /api/mobile/voucher-forms/[id]/sign', () => {
  // The signed PNG must be readable: its sha256 is recorded on the entry (M1).
  beforeEach(() => m.loadUploadBytes.mockResolvedValue(Buffer.from('png')));

  it('400 for an /uploads/ URL outside the caller’s own signature key prefix', async () => {
    const res = await SIGN(jsonReq('http://x/s', { slotKey: 'hirer', name: 'Tan', url: '/uploads/breakdown-photos/unlinked/mu-2/x.png' }), params('42'));
    expect(res.status).toBe(400);
    expect(m.addSignature).not.toHaveBeenCalled();
  });

  it('400 when the URL is not an /uploads/ path', async () => {
    const res = await SIGN(
      jsonReq('http://x/s', { slotKey: 'hirer', name: 'Tan', url: 'https://evil.example/x.png' }),
      params('42'),
    );
    expect(res.status).toBe(400);
    expect(m.addSignature).not.toHaveBeenCalled();
  });

  it('400 on a javascript: URL', async () => {
    const res = await SIGN(
      jsonReq('http://x/s', { slotKey: 'hirer', name: 'Tan', url: 'javascript:alert(1)' }),
      params('42'),
    );
    expect(res.status).toBe(400);
  });

  it('404 when the voucher belongs to another CCR', async () => {
    m.getVoucherFormWithOwner.mockResolvedValueOnce({ form: DRAFT, createdByMobileUser: 'mu-2' });
    const res = await SIGN(
      jsonReq('http://x/s', { slotKey: 'hirer', name: 'Tan', url: OWN_SIG }),
      params('42'),
    );
    expect(res.status).toBe(404);
  });

  it('400 when the store rejects the slot key', async () => {
    m.addSignature.mockRejectedValueOnce(new Error('Unknown signature slot: ghost'));
    const res = await SIGN(
      jsonReq('http://x/s', { slotKey: 'ghost', name: 'Tan', url: OWN_SIG }),
      params('42'),
    );
    expect(res.status).toBe(400);
  });

  it('409 SECTION_LOCKED when re-signing a slot of a locked leg', async () => {
    const { SectionLockedError } = await import('@/server/vehicleVoucherForms/store');
    m.addSignature.mockRejectedValueOnce(new SectionLockedError(['open']));
    const res = await SIGN(
      jsonReq('http://x/s', { slotKey: 'open-hirer', name: 'Tan', url: OWN_SIG }),
      params('42'),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'SECTION_LOCKED', sections: ['open'] });
  });

  it('passes the signer as the lock audit actor', async () => {
    await SIGN(jsonReq('http://x/s', { slotKey: 'hirer', name: 'Tan', url: OWN_SIG }), params('42'));
    expect(m.addSignature).toHaveBeenCalledWith(42, expect.objectContaining({ slotKey: 'hirer' }), { mobileUserId: 'mu-1', name: 'CCR Tan' });
  });

  it('409 when the voucher is already signed', async () => {
    m.addSignature.mockResolvedValueOnce(null);
    const res = await SIGN(
      jsonReq('http://x/s', { slotKey: 'hirer', name: 'Tan', url: OWN_SIG }),
      params('42'),
    );
    expect(res.status).toBe(409);
  });

  it('200 on a valid signature', async () => {
    const res = await SIGN(
      jsonReq('http://x/s', { slotKey: 'hirer', name: 'Tan', url: OWN_SIG }),
      params('42'),
    );
    expect(res.status).toBe(200);
  });
});

describe('POST /api/mobile/voucher-forms/[id]/generate', () => {
  it('400 when a required signature is missing', async () => {
    m.getVoucherFormWithOwner.mockResolvedValueOnce({
      form: { ...DRAFT, signatures: [] },
      createdByMobileUser: 'mu-1',
    });
    const res = await GENERATE(jsonReq('http://x/g', {}), params('42'));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('SIGNATURE_REQUIRED');
    expect(m.renderVoucherPdf).not.toHaveBeenCalled();
  });

  it('a queued generate (awaitSignatures) answers 409 SIGNATURE_PENDING while signs are still syncing', async () => {
    m.getVoucherFormWithOwner.mockResolvedValueOnce({ form: { ...DRAFT, signatures: [] }, createdByMobileUser: 'mu-1' });
    const res = await GENERATE(jsonReq('http://x/g', { awaitSignatures: true }), params('42'));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('SIGNATURE_PENDING');
    expect(m.renderVoucherPdf).not.toHaveBeenCalled();
  });

  it('400 on an unknown generate body field', async () => {
    expect((await GENERATE(jsonReq('http://x/g', { pdfUrl: '/x' }), params('42'))).status).toBe(400);
  });

  it('generates, finalizes and attaches when every required slot is signed', async () => {
    const res = await GENERATE(jsonReq('http://x/g', {}), params('42'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.pdfUrl).toMatch(/^\/uploads\/voucher-forms\/42\/.+\.pdf$/);
    expect(m.finalizeVoucher).toHaveBeenCalled();
    expect(m.attachVoucherPdfToJob).toHaveBeenCalled();
  });

  it('is idempotent for an already-signed voucher', async () => {
    m.getVoucherFormWithOwner.mockResolvedValueOnce({
      form: { ...DRAFT, status: 'SIGNED', pdfUrl: '/uploads/voucher-forms/42/old.pdf' },
      createdByMobileUser: 'mu-1',
    });
    const res = await GENERATE(jsonReq('http://x/g', {}), params('42'));
    expect(res.status).toBe(200);
    expect((await res.json()).data.pdfUrl).toBe('/uploads/voucher-forms/42/old.pdf');
    expect(m.renderVoucherPdf).not.toHaveBeenCalled();
  });

  it('400 on a non-numeric id', async () => {
    const res = await GENERATE(jsonReq('http://x/g', {}), params('abc'));
    expect(res.status).toBe(400);
  });
});
