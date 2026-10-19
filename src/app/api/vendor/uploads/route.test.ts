import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  verify: vi.fn(), put: vi.fn(), state: vi.fn(), ensure: vi.fn(), audit: vi.fn(), query: vi.fn(), rate: vi.fn(),
}));
vi.mock('@/lib/db', () => {
  const request = () => {
    const r = { input: () => r, query: m.query };
    return r;
  };
  return { getPool: vi.fn(async () => ({ request })), getReadPool: vi.fn(), getLockPool: vi.fn(), sql: { Int: 'Int', NVarChar: () => 'NVarChar' } };
});
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
}));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.rate }));
vi.mock('@/server/sharepoint/store', () => ({ putUpload: m.put }));
vi.mock('@/server/vendorPortal/lifecycle.sql', () => ({ readExec: vi.fn(async () => () => ({})), readQuoteState: m.state }));
vi.mock('@/server/vendorPortal/lifecycle.core', () => ({ ensureSchema: m.ensure, audit: m.audit }));

import { POST } from './route';

const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: false };
const PDF = Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(8)]);

/** A multipart request as a browser sends it: encoded bytes with their Content-Type and Content-Length. */
async function req(
  parts: { file?: Buffer; type?: string; name?: string; quotationId?: string },
  headers: Record<string, string | null> = {},
) {
  const form = new FormData();
  if (parts.file) form.append('file', new Blob([new Uint8Array(parts.file)], { type: parts.type ?? '' }), parts.name ?? 'f.bin');
  if (parts.quotationId !== undefined) form.append('quotationId', parts.quotationId);
  const encoded = new Request('https://x.invalid', { method: 'POST', body: form });
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  const all: Record<string, string | null> = {
    origin: 'https://fleet.example', host: 'fleet.example',
    'content-type': encoded.headers.get('content-type'), 'content-length': String(bytes.byteLength), ...headers,
  };
  const h = new Headers();
  for (const [k, v] of Object.entries(all)) if (v != null) h.set(k, v);
  return new NextRequest('https://fleet.example/api/vendor/uploads', { method: 'POST', headers: h, body: bytes });
}

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.verify.mockResolvedValue(principal);
  m.rate.mockResolvedValue({ allowed: true, remaining: 10, resetIn: 1000, justTripped: false });
  m.put.mockImplementation(async (a: { relativeKey: string }) => ({ appUrl: `/uploads/${a.relativeKey}`, driveItemId: null, webUrl: null, storedInSharePoint: false }));
  m.state.mockResolvedValue({ status: 'AWAITING_VENDOR', revision: 1, kind: 'ORIGINAL', workshopJobId: 'wj-1', subtotal: 0, initiator: 1 });
  m.ensure.mockResolvedValue(undefined);
  m.query.mockResolvedValue({ rowsAffected: [1] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/vendor/uploads', () => {
  it('401 without a session; 503 when the portal is off; 403 cross-origin', async () => {
    m.verify.mockResolvedValue(null);
    expect((await POST(await req({ file: PDF, type: 'application/pdf' }))).status).toBe(401);
    m.verify.mockResolvedValue(principal);
    expect((await POST(await req({ file: PDF, type: 'application/pdf' }, { origin: 'https://evil.example' }))).status).toBe(403);
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    expect((await POST(await req({ file: PDF, type: 'application/pdf' }))).status).toBe(503);
    expect(m.put).not.toHaveBeenCalled();
  });

  it('201: stores an image under /uploads/vendor/<token vendorId>/<uuid>.<ext>, rate-limited per vendor user', async () => {
    const res = await POST(await req({ file: PNG, type: 'image/png' }));
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const { data } = await res.json();
    expect(data.url).toMatch(/^\/uploads\/vendor\/v1\/[0-9a-f-]{36}\.png$/);
    expect(data).toMatchObject({ contentType: 'image/png', size: PNG.length, attachedToQuotation: false });
    expect(m.put).toHaveBeenCalledWith(expect.objectContaining({ mimeType: 'image/png', extension: 'png', category: 'vendor-portal' }));
    expect(m.rate).toHaveBeenCalledWith('vendor-upload:u1', expect.any(Object));
    expect(m.audit).toHaveBeenCalledWith('VENDOR_UPLOAD', expect.objectContaining({ vendorId: 'v1' }), expect.any(String));
    expect(m.query).not.toHaveBeenCalled();
  });

  it('accepts HEIC by its ftyp brand', async () => {
    const res = await POST(await req({ file: HEIC, type: 'image/heic' }));
    expect(res.status).toBe(201);
    expect((await res.json()).data.url).toMatch(/\.heic$/);
  });

  it('PDF with this vendor’s quotationId is attached as pdf_url (vendor-scoped update)', async () => {
    const res = await POST(await req({ file: PDF, type: 'application/pdf', quotationId: '12' }));
    expect(res.status).toBe(201);
    expect((await res.json()).data.attachedToQuotation).toBe(true);
    expect(m.state).toHaveBeenCalledWith(expect.any(Function), 'v1', 12);
    expect(String(m.query.mock.calls[0][0])).toMatch(/UPDATE quotations SET pdf_url[\s\S]*vendor_id = @vendorId/);
  });

  it('400: spoofed MIME (png bytes declared application/pdf), unknown bytes, no file, empty file', async () => {
    expect((await POST(await req({ file: PNG, type: 'application/pdf' }))).status).toBe(400);
    expect((await POST(await req({ file: Buffer.from('<html><script>'), type: 'image/png' }))).status).toBe(400);
    expect((await POST(await req({ quotationId: '1' }))).status).toBe(400);
    expect((await POST(await req({ file: Buffer.alloc(0), type: 'image/png' }))).status).toBe(400);
    expect(m.put).not.toHaveBeenCalled();
  });

  it('411 when Content-Length is missing or not a number — nothing read or stored', async () => {
    expect((await POST(await req({ file: PNG, type: 'image/png' }, { 'content-length': null }))).status).toBe(411);
    const r = await POST(await req({ file: PNG, type: 'image/png' }, { 'content-length': 'abc' }));
    expect(r.status).toBe(411);
    expect((await r.json()).error).toBe('Length required');
    expect(m.rate).not.toHaveBeenCalled();
    expect(m.put).not.toHaveBeenCalled();
  });

  it('413 when the body streams past the cap despite a small (lying) Content-Length', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(15 * 1024 * 1024 + 64 * 1024)]);
    const res = await POST(await req({ file: big, type: 'image/png' }, { 'content-length': '1000' }));
    expect(res.status).toBe(413);
    expect(m.put).not.toHaveBeenCalled();
  });

  it('413: oversized by Content-Length header and by actual size', async () => {
    expect((await POST(await req({ file: PNG, type: 'image/png' }, { 'content-length': String(40 * 1024 * 1024) }))).status).toBe(413);
    const big = Buffer.concat([PNG, Buffer.alloc(15 * 1024 * 1024)]);
    expect((await POST(await req({ file: big, type: 'image/png' }))).status).toBe(413);
    expect(m.put).not.toHaveBeenCalled();
  });

  it('404 for another vendor’s (or malformed) quotationId; 409 when the quote is no longer editable', async () => {
    m.state.mockResolvedValueOnce(null);
    expect((await POST(await req({ file: PDF, type: 'application/pdf', quotationId: '77' }))).status).toBe(404);
    expect(m.state).toHaveBeenCalledWith(expect.any(Function), 'v1', 77);
    expect((await POST(await req({ file: PDF, type: 'application/pdf', quotationId: 'abc' }))).status).toBe(404);
    m.state.mockResolvedValueOnce({ status: 'APPROVED' });
    expect((await POST(await req({ file: PDF, type: 'application/pdf', quotationId: '12' }))).status).toBe(409);
    expect(m.put).not.toHaveBeenCalled();
  });

  it('429 when rate limited; 415 for non-multipart; unknown errors → generic 500', async () => {
    m.rate.mockResolvedValueOnce({ allowed: false, remaining: 0, resetIn: 60_000, justTripped: true });
    const r429 = await POST(await req({ file: PNG, type: 'image/png' }));
    expect(r429.status).toBe(429);
    expect(r429.headers.get('retry-after')).toBe('60');
    const json = new NextRequest('https://fleet.example/api/vendor/uploads', {
      method: 'POST', headers: { origin: 'https://fleet.example', host: 'fleet.example', 'content-type': 'application/json' }, body: '{}',
    });
    expect((await POST(json)).status).toBe(415);
    m.put.mockRejectedValueOnce(new Error('graph secret'));
    const r500 = await POST(await req({ file: PNG, type: 'image/png' }));
    expect(r500.status).toBe(500);
    expect(JSON.stringify(await r500.json())).not.toContain('secret');
  });
});
