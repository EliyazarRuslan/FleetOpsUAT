import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  rate: vi.fn(),
  verify: vi.fn(),
  findJob: vi.fn(),
  put: vi.fn(),
  insert: vi.fn(),
  schema: vi.fn(),
  vendorId: null as string | null,
}));

vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.rate }));
vi.mock('@/lib/db', () => {
  const request = () => {
    const r = {
      input: () => r,
      query: async (q: string) => ({ recordset: q.includes('SELECT vendor_id') ? [{ vendor_id: m.vendorId }] : [], rowsAffected: [1] }),
    };
    return r;
  };
  return { getPool: vi.fn(async () => ({ request })), getReadPool: vi.fn(), sql: { Int: 'int', NVarChar: () => 'nv' } };
});
vi.mock('@/server/db', () => ({ getDb: () => ({ workshopJob: { findUnique: m.findJob, update: vi.fn(async () => ({})) } }) }));
vi.mock('@/server/sharepoint/store', () => ({ putStorageFile: m.put }));
vi.mock('@/server/workshopQuotations', () => ({ insertQuotation: m.insert, getQuotationById: vi.fn(async () => ({ quotationRef: 'Q-1' })) }));
vi.mock('@/server/quotationPortal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/quotationPortal')>()),
  verifyQuotationToken: m.verify,
  incrementTokenSubmissions: vi.fn(async () => {}),
}));
vi.mock('@/server/workflow', () => ({ startInstance: vi.fn(async () => ({ success: true })) }));
vi.mock('@/server/vendorPortal/schema', () => ({ hasVendorPortalSchema: m.schema }));

import { POST } from './route';

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const HTML = new TextEncoder().encode('<html><script>alert(1)</script></html>');

function req(file?: { bytes: Uint8Array<ArrayBuffer>; type: string }, headers: Record<string, string> = {}) {
  const form = new FormData();
  form.append('items', JSON.stringify([{ description: 'Pads', quantity: 1, unitPrice: 100 }]));
  if (file) form.append('file', new File([file.bytes], 'q', { type: file.type }));
  return new NextRequest('http://localhost/api/quotations/portal/tok/submit', { method: 'POST', body: form, headers });
}
const ctx = { params: Promise.resolve({ token: 'tok' }) };

beforeEach(() => {
  vi.clearAllMocks();
  m.vendorId = null;
  m.rate.mockResolvedValue({ allowed: true, remaining: 1, resetIn: 0, justTripped: false });
  m.verify.mockResolvedValue({ workshopJobId: 'wj1', createdBy: 3 });
  m.findJob.mockResolvedValue({ id: 'wj1', status: 'ONGOING', workOrderNumber: null, vehicle: { vehicleNumber: 'SGP1A', customerName: null } });
  m.insert.mockResolvedValue(77);
  m.schema.mockResolvedValue(true);
});

describe('legacy /q submit hardening', () => {
  it('rate-limits on the proxy-appended (rightmost) X-Forwarded-For hop, not the client-forged leftmost one', async () => {
    await POST(req(undefined, { 'x-forwarded-for': '1.2.3.4, 10.0.0.9' }), ctx);
    expect(m.rate).toHaveBeenCalledWith('qportal-submit:10.0.0.9');
  });

  it('stores a real PDF under its sniffed type', async () => {
    const res = await POST(req({ bytes: PDF, type: 'application/pdf' }), ctx);
    expect(res.status).toBe(201);
    expect(m.put).toHaveBeenCalledWith(expect.objectContaining({ mimeType: 'application/pdf' }));
  });

  it.each([
    ['HTML disguised as a PDF', { bytes: HTML, type: 'application/pdf' }],
    ['PNG bytes declared as PDF', { bytes: PNG, type: 'application/pdf' }],
    ['unknown type', { bytes: HTML, type: 'text/html' }],
  ])('%s → 400, nothing stored', async (_l, file) => {
    const res = await POST(req(file), ctx);
    expect(res.status).toBe(400);
    expect(m.put).not.toHaveBeenCalled();
    expect(m.insert).not.toHaveBeenCalled();
  });

  it('a job released to a portal vendor → 409, no quotation', async () => {
    m.vendorId = 'vnd_1';
    const res = await POST(req(), ctx);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ success: false, error: 'This job is handled in the vendor portal' });
    expect(m.insert).not.toHaveBeenCalled();
  });

  it('without the vendor-portal schema the vendor check is skipped', async () => {
    m.schema.mockResolvedValue(false);
    m.vendorId = 'vnd_1';
    expect((await POST(req(), ctx)).status).toBe(201);
  });
});
